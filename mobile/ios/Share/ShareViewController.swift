import UIKit
import SwiftUI
import UniformTypeIdentifiers
import KadaKit

// Codync SharedItems/ShareModel/ShareDelivery: original destination, copied files and stable send nonce.
// Fixed source/license: third_party/Codync/SYSTEM-SHARE-SOURCES.json.
private struct ShareFile:Codable{let path:String;let name:String;let type:String;var uploaded:String?}
private struct ShareCommand:Codable{let computer:String;let account:String;let device:String;let pairing:String;let conversation:String;let message:String;let source:String;let request:String;var files:[ShareFile]}
private struct ShareTarget:Identifiable{let id:String;let title:String}
@MainActor private final class ShareModel:ObservableObject{
    @Published var hosts:[PortalHost]=[];@Published var host:PortalHost?;@Published var targets:[ShareTarget]=[];@Published var selected:String?
    @Published var text="";@Published var files:[ShareFile]=[];@Published var busy=false;@Published var problem="";@Published var done=false;@Published var pending:ShareCommand?
    private var source="";private var pairing="";private let store=DeviceStore();private var client:PortalClient?;private var task:Task<Void,Never>?
    private let folder=FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0].appending(path:"system-shares",directoryHint:.isDirectory)
    func run(_ action:@escaping @MainActor ()async throws->Void){guard !busy else{return};busy=true;problem="";task=Task{do{try await action()}catch is CancellationError{}catch{problem=error.localizedDescription};busy=false}}
    func load(_ items:[NSExtensionItem]){run{
        self.hosts=try self.store.hosts();let prior=try self.store.draft("system-share:pending");if !prior.isEmpty{let saved=try JSONDecoder().decode(ShareCommand.self,from:Data(prior.utf8));self.pending=saved;self.text=saved.message;self.selected=saved.conversation;self.host=self.hosts.first{$0.id==saved.computer&&$0.accountId==saved.account&&$0.deviceId==saved.device};return}
        try FileManager.default.createDirectory(at:self.folder,withIntermediateDirectories:true);var lines:[String]=[],files:[ShareFile]=[]
        for item in items{var own:[String]=[];for provider in item.attachments ?? []{
            if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier),!provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier){if let url=try await self.item(provider,type:UTType.url.identifier) as? URL,!url.isFileURL{own.append(url.absoluteString)};continue}
            if provider.suggestedName==nil,provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier){if let text=try await self.item(provider,type:UTType.plainText.identifier) as? String,!text.isEmpty{own.append(text)};continue}
            guard files.count<4 else{throw PortalError("一次最多分享四个文件。")};guard let type=provider.registeredTypeIdentifiers.first(where:{UTType($0)?.conforms(to:.data)==true}) else{throw PortalError("分享方没有提供可读取的文件。")}
            let copied:ShareFile=try await withCheckedThrowingContinuation{continuation in provider.loadFileRepresentation(forTypeIdentifier:type){url,error in
                do{if let error{throw error};guard let url else{throw PortalError("原分享文件不可读。")};let size=try url.resourceValues(forKeys:[.fileSizeKey]).fileSize ?? 0;guard size<=5*1024*1024 else{throw PortalError("分享文件不能超过 5 MiB。")}
                    let name=(provider.suggestedName ?? url.lastPathComponent).replacingOccurrences(of:"/",with:"_").replacingOccurrences(of:"\\",with:"_");let ext=(name as NSString).pathExtension.isEmpty ? UTType(type)?.preferredFilenameExtension:nil;let filename=name+(ext.map{"."+$0} ?? "")
                    let destination=self.folder.appending(path:UUID().uuidString);try FileManager.default.copyItem(at:url,to:destination);try FileManager.default.setAttributes([.protectionKey:FileProtectionType.completeUntilFirstUserAuthentication],ofItemAtPath:destination.path)
                    continuation.resume(returning:ShareFile(path:destination.path,name:String(filename.prefix(180)),type:UTType(type)?.preferredMIMEType ?? "application/octet-stream"))
                }catch{continuation.resume(throwing:error)}
            }};files.append(copied)
        };if let caption=item.attributedContentText?.string,!caption.isEmpty,!own.contains(caption){lines.append(caption)};lines+=own}
        self.source=String(lines.joined(separator:"\n").prefix(32000));self.text=self.source;self.files=files
    }}
    private func item(_ provider:NSItemProvider,type:String)async throws->NSSecureCoding{return try await withCheckedThrowingContinuation{continuation in provider.loadItem(forTypeIdentifier:type,options:nil){value,error in if let error{continuation.resume(throwing:error)}else if let value{continuation.resume(returning:value)}else{continuation.resume(throwing:PortalError("原分享内容不可读。"))}}}}
    func choose(_ value:PortalHost){run{await self.client?.close();let client=PortalClient(host:value,identity:try DeviceIdentity.load());self.client=client;let session=try await client.session();guard session["accountId"] as? String==value.accountId,session["deviceId"] as? String==value.deviceId,let pairing=session["pairingId"] as? String else{throw PortalError("原电脑配对身份已变化。")};self.pairing=pairing;self.host=value;self.selected=nil;self.targets=try await client.conversations().compactMap{row in guard let id=row["conversationId"] as? String else{return nil};return ShareTarget(id:id,title:row["title"] as? String ?? "对话")};if let id=session["assistantChatTaskId"] as? String{self.targets.insert(ShareTarget(id:"assistant:"+id,title:"原具名助手"),at:0)}}}
    private func record(_ command:ShareCommand)throws{try store.draft("system-share:pending",text:String(decoding:JSONEncoder().encode(command),as:UTF8.self));pending=command}
    func send(){run{let command:ShareCommand;if let pending=self.pending{command=pending}else{guard let host=self.host,let selected=self.selected,self.text.count<=32000,!self.text.contains("\0"),!self.text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty || !self.files.isEmpty else{throw PortalError("先选择原电脑、对话与分享内容。")};command=ShareCommand(computer:host.id,account:host.accountId,device:host.deviceId,pairing:self.pairing,conversation:selected,message:self.text,source:self.source,request:UUID().uuidString,files:self.files);try self.record(command)}
        guard let host=self.hosts.first(where:{$0.id==command.computer&&$0.accountId==command.account&&$0.deviceId==command.device}) else{throw PortalError("原电脑配对已移除，不转交其他电脑。")};let client=PortalClient(host:host,identity:try DeviceIdentity.load());do{let session=try await client.session();guard session["pairingId"] as? String==command.pairing,session["accountId"] as? String==command.account,session["deviceId"] as? String==command.device else{throw PortalError("原配对身份已变化，保留分享。")};var current=command
            for index in current.files.indices{let file=current.files[index];if file.uploaded != nil{continue};let url=URL(fileURLWithPath:file.path).resolvingSymlinksInPath();guard url.path.hasPrefix(self.folder.resolvingSymlinksInPath().path+"/") else{throw PortalError("原分享文件不在扩展私有目录。")};let data=try Data(contentsOf:url,options:.mappedIfSafe);guard data.count<=5*1024*1024 else{throw PortalError("原分享文件超过 5 MiB。")};let reply=try await client.bytes(PortalClient.route(current.conversation)+"/uploads",method:"POST",body:data,type:file.type,filename:file.name);guard (200..<300).contains(reply.status),let value=try JSONSerialization.jsonObject(with:reply.data) as? [String:Any],let id=value["id"] as? String else{throw PortalError("原分享文件上传未确认。")};current.files[index].uploaded=id;try self.record(current)}
            let ids=current.files.compactMap(\.uploaded);try Task.checkCancellation();try await client.send(current.conversation,text:current.message,requestID:current.request,attachments:ids,pasted:!current.source.isEmpty&&current.message.contains(current.source) ? [current.source]:[])
            try self.store.draft("system-share:last",text:String(decoding:JSONEncoder().encode(current),as:UTF8.self));try self.store.draft("system-share:pending",text:"");self.pending=nil;self.done=true;await client.close()
        }catch{await client.close();throw error}
    }}
    func dismissPending(){guard !busy,let pending else{return};do{try store.draft("system-share:last",text:String(decoding:JSONEncoder().encode(pending),as:UTF8.self));try store.draft("system-share:pending",text:"");self.pending=nil;selected=nil;problem="仅结束本机等待，原消息可能已发送；没有取消或重做。"}catch{problem=error.localizedDescription}}
    func stop(){task?.cancel();let client=self.client;self.client=nil;Task{await client?.close()}}
}
private struct ShareView:View{
    @ObservedObject var model:ShareModel;let close:()->Void
    var body:some View{NavigationStack{Form{if !model.problem.isEmpty{Text(model.problem).foregroundStyle(.red)};if model.done{Text("已发送到原对话。");Button("完成",action:close)}else if let pending=model.pending{Section("原分享待确认"){Text(pending.conversation);Text(pending.message);Button("续办同一分享"){model.send()};Button("仅结束本机等待"){model.dismissPending()}}.disabled(model.busy)}else{
        TextField("给助手的话（分享内容保留来源）",text:$model.text,axis:.vertical).lineLimit(3...8)
        if model.host==nil{Section("原电脑"){ForEach(model.hosts){host in Button(host.computer.name){model.choose(host)}};if model.hosts.isEmpty{Text("先在 Kada 中配对原电脑。")}}}else{Section(model.host!.computer.name){Button("选择其他电脑"){model.host=nil;model.selected=nil};Button("发送到新对话"){model.selected=UUID().uuidString.lowercased()};ForEach(model.targets){target in Button((model.selected==target.id ? "✓ ":"")+target.title){model.selected=target.id}}};Section("文件"){ForEach(Array(model.files.enumerated()),id:\.offset){_,file in Text(file.name)}};Button("确认目标并发送"){model.send()}.disabled(model.selected==nil||model.busy)}
    };if model.busy{ProgressView()}}.navigationTitle("分享给 Kada").toolbar{ToolbarItem(placement:.cancellationAction){Button("关闭",action:close).disabled(model.busy)}}}}
}
final class ShareViewController:UIViewController{
    private let model=ShareModel()
    override func viewDidLoad(){super.viewDidLoad();let view=UIHostingController(rootView:ShareView(model:model){[weak self] in self?.extensionContext?.completeRequest(returningItems:nil)});addChild(view);view.view.frame=self.view.bounds;view.view.autoresizingMask=[.flexibleWidth,.flexibleHeight];self.view.addSubview(view.view);view.didMove(toParent:self);model.load(extensionContext?.inputItems as? [NSExtensionItem] ?? [])}
    override func viewDidDisappear(_ animated:Bool){super.viewDidDisappear(animated);model.stop()}
}
