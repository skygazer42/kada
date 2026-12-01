import SwiftUI
import ImageIO
import CryptoKit
import KadaKit

// Actual Windows-MCP PNG and UI input via the original paired native client, no new desktop runtime.
// Fixed sources/licenses: third_party/WindowsMCP/NATIVE-SYSTEM-DESKTOP-SOURCES.json.
private typealias SystemRecord=[String:Any]
private func systemText(_ value:SystemRecord,_ key:String)->String{value[key] as? String ?? ""}
private func systemJSON<T:Encodable>(_ value:T)throws->String{String(decoding:try JSONEncoder().encode(value),as:UTF8.self)}
private struct OriginalSystemView:Codable{let command:SystemDesktopCommand;let id:String}
@MainActor private final class NativeSystemDesktopModel:ObservableObject{
    let source:PortalClient;let pairingId:String
    @Published private(set) var rows:[SystemRecord]=[]
    @Published private(set) var pending:SystemDesktopCommand?
    @Published private(set) var original:OriginalSystemView?
    @Published private(set) var frameId:String?
    @Published private(set) var image:UIImage?
    @Published private(set) var width=0.0
    @Published private(set) var height=0.0
    @Published private(set) var busy=false
    @Published var problem=""
    @Published private(set) var notice=""
    private var ready=true;private var active=true;private var client:PortalClient?;private var work:Task<Void,Never>?
    private let store=DeviceStore();private let key:String
    init(source:PortalClient,pairingId:String){self.source=source;self.pairingId=pairingId;key="system-desktop:\(source.host.id):\(source.host.accountId):\(source.host.deviceId):\(pairingId)"
        do{let raw=try store.draft(key);if !raw.isEmpty{let command=try JSONDecoder().decode(SystemDesktopCommand.self,from:Data(raw.utf8));try command.validate();pending=command};let saved=try store.draft(key+":active");if !saved.isEmpty{let value=try JSONDecoder().decode(OriginalSystemView.self,from:Data(saved.utf8));try value.command.validate();guard value.command.kind=="open",value.id.range(of:"^[A-Za-z0-9_-]{43}$",options:.regularExpression) != nil else{throw PortalError("原接管身份不可用。")};original=value};for command in [pending,original?.command].compactMap({$0}){guard command.computerId==source.host.id,command.accountId==source.host.accountId,command.deviceId==source.host.deviceId,command.pairingId==pairingId else{throw PortalError("原接管配对身份不符。")}}}
        catch{ready=false;problem="原本机接管日志不可读，保留记录并停止新操作。"}
    }
    var editable:Bool{active&&ready && !busy&&pending==nil}
    private func connection()throws->PortalClient{guard let client else{throw PortalError("原本机连接尚不可用。")};return client}
    private func session()async throws->SystemRecord{let value=try await connection().session();guard value["accountId"] as? String==source.host.accountId,value["deviceId"] as? String==source.host.deviceId,value["pairingId"] as? String==pairingId else{throw PortalError("原电脑或配对变化，不改投本机控制。")};return value}
    private func proof(_ command:SystemDesktopCommand)async throws{guard let open=command.kind=="open" ? command:original?.command else{throw PortalError("原桌面身份命令不可用。")};let nonce=DesktopHostProof.nonce();guard let response=try await connection().request("/remote/api/system-desktops/"+open.scopeId+"/proof",method:"POST",value:["nonce":nonce]) as? SystemRecord else{throw PortalError("原桌面身份挑战无响应。")};let slot=key+":proof:"+open.scopeId,previous=try store.draft(slot),physical=try DesktopHostProof.verify(host:source.host,scopeId:open.scopeId,driverKey:systemText(open.body(),"driverKey"),nonce:nonce,response:response,previousSession:previous.isEmpty ? nil:previous);try store.draft(slot,text:physical)}
    func launch(_ action:@escaping @MainActor ()async throws->Void){guard active,!busy else{return};busy=true;problem="";work=Task{do{try await action()}catch is CancellationError{}catch{if active{problem=error.localizedDescription}};if active{busy=false}}}
    func start(){guard client==nil else{return};launch{let client=await self.source.fork();guard self.active else{await client.close();return};self.client=client;try await self.load()}}
    private func load()async throws{_=try await session();guard let values=try await connection().request("/remote/api/system-desktops") as? [SystemRecord],values.allSatisfy({systemText($0,"scopeId").range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil&&systemText($0,"driverKey").range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil}) else{throw PortalError("原本机授权目录不可读。")};try Task.checkCancellation();if active{rows=values}}
    func refresh(){launch{try await self.load()}}
    private func save(_ command:SystemDesktopCommand)throws{guard ready else{throw PortalError("原接管日志不可用。")};try store.draft(key,text:systemJSON(command));pending=command}
    private func clear(_ command:SystemDesktopCommand)throws{guard pending==command else{return};try store.draft(key+":last",text:systemJSON(command));try store.draft(key,text:"");pending=nil}
    private func accept(_ command:SystemDesktopCommand,_ response:SystemRecord)throws{guard let result=try command.result(response) else{notice="尚无原记录，保留同一命令；不从缺回执推断操作未发生。";return};let status=systemText(result,"status")
        if command.kind=="open"{let value=OriginalSystemView(command:command,id:systemText(result,"id"));try store.draft(key+":active",text:systemJSON(value));original=value;if status=="open",result["held"] as? Bool==true{try clear(command);notice="已接原Windows桌面；先读取当前画面。"}}
        else if command.kind=="input",["returned","refused"].contains(status){try clear(command);notice=status=="returned" ? "原驱动已返回；重新读取画面确认实际效果。":"原输入已拒绝。"}
        else if command.kind=="close",status=="closed",result["held"] as? Bool==false{if let original{let driver=systemText(try original.command.body(),"driverKey");try store.finishRequestID(key+":open:"+original.command.scopeId+":"+driver,requestId:original.command.requestId)};try store.draft(key+":active",text:"");original=nil;frameId=nil;image=nil;try clear(command);notice="原本机接管已关闭，没有操作后来窗口。"}
        if status=="unknown"{notice="原"+command.kind+"结果未知，保留请求；输入不能自动重发。"}
    }
    private func perform(_ command:SystemDesktopCommand)async throws{guard ready,pending==nil||pending==command,command.belongs(host:source.host,session:try await session()) else{throw PortalError("只能处理原配对同一命令。")};if command.kind != "close"{try await proof(command)};try save(command);if command.kind=="input"{frameId=nil;image=nil};guard let value=try await connection().request(command.path,method:"POST",value:try command.body()) as? SystemRecord else{throw PortalError("原操作结果未确认。")};try Task.checkCancellation();if active{try accept(command,value)}}
    func open(_ row:SystemRecord){guard editable,original==nil else{return};do{let scope=systemText(row,"scopeId"),driver=systemText(row,"driverKey"),request=try store.requestID(key+":open:"+scope+":"+driver,text:driver);let command=try SystemDesktopCommand(host:source.host,pairingId:pairingId,scopeId:scope,kind:"open",requestId:request,body:["requestId":request,"driverKey":driver]);launch{try await self.perform(command)}}catch{problem=error.localizedDescription}}
    private func capture()async throws{guard ready,pending==nil,let view=original,view.command.belongs(host:source.host,session:try await session()),let response=try await connection().request("/remote/api/system-desktops/"+view.command.scopeId+"/views/"+view.id+"/frame",method:"POST",value:[:]) as? SystemRecord,systemText(response,"scopeId")==view.command.scopeId,systemText(response,"viewId")==view.id,response["held"] as? Bool==true,let frame=response["frame"] as? SystemRecord,systemText(frame,"id").range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil,systemText(frame,"mimeType")=="image/png" else{throw PortalError("原Windows截图身份不可用。")}
        try await proof(view.command);let encoded=systemText(frame,"data");guard encoded.utf8.count<=12*1024*1024,let data=Data(base64Encoded:encoded),data.count<=8*1024*1024,let source=CGImageSourceCreateWithData(data as CFData,nil),let properties=CGImageSourceCopyPropertiesAtIndex(source,0,nil) as? [CFString:Any],let width=properties[kCGImagePropertyPixelWidth] as? NSNumber,let height=properties[kCGImagePropertyPixelHeight] as? NSNumber,width.intValue>0,height.intValue>0,width.int64Value*height.int64Value<=25_000_000,width.intValue==(frame["width"] as? NSNumber)?.intValue,height.intValue==(frame["height"] as? NSNumber)?.intValue,let image=UIImage(data:data) else{throw PortalError("原PNG大小或内容不可用。")};try Task.checkCancellation();if active,original?.id==view.id{self.frameId=systemText(frame,"id");self.image=image;self.width=width.doubleValue;self.height=height.doubleValue}
    }
    func readFrame(){guard editable else{return};frameId=nil;launch{try await self.capture()}}
    func input(_ fields:SystemRecord){guard editable,let view=original,let frameId else{return};do{let request=UUID().uuidString,command=try SystemDesktopCommand(host:source.host,pairingId:pairingId,scopeId:view.command.scopeId,kind:"input",requestId:request,body:["requestId":request,"frameId":frameId,"input":fields],viewId:view.id);launch{try await self.perform(command);if self.pending==nil{try await self.capture()}}}catch{problem=error.localizedDescription}}
    func readReceipt(){guard let command=pending else{return};launch{guard command.belongs(host:self.source.host,session:try await self.session()),let value=try await self.connection().request(command.receiptPath,method:"POST",value:try command.query()) as? SystemRecord else{throw PortalError("只能查询原本机命令回执。")};try Task.checkCancellation();if self.active{try self.accept(command,value)}}}
    func observeUnknown(){guard let command=pending,command.kind=="input" else{return};launch{try self.clear(command);self.notice="原输入未知事实保留在上次命令与宿主记录，仅读当前新画面。";try await self.capture()}}
    private func closeCommand(_ view:OriginalSystemView)throws->SystemDesktopCommand{try SystemDesktopCommand(host:source.host,pairingId:pairingId,scopeId:view.command.scopeId,kind:"close",requestId:"return-"+view.id,body:["requestId":"return-"+view.id],viewId:view.id)}
    func handBack(){guard !busy,let original else{return};do{if let pending{try clear(pending)};frameId=nil;image=nil;let command=try closeCommand(original);launch{try await self.perform(command)}}catch{problem=error.localizedDescription}}
    func continueClose(){guard let pending,pending.kind=="close" else{return};launch{try await self.perform(pending)}}
    func stop(){active=false;work?.cancel();frameId=nil;image=nil;let saved=original,waiting=pending,connection=client;client=nil;guard let connection else{return}
        Task{do{var target=saved;let session=try await connection.session();if target==nil,let waiting,waiting.kind=="open",waiting.belongs(host:self.source.host,session:session),let receipt=try await connection.request(waiting.receiptPath,method:"POST",value:try waiting.query()) as? SystemRecord,let result=try waiting.result(receipt){target=OriginalSystemView(command:waiting,id:systemText(result,"id"))}
            if let target{let command=try self.closeCommand(target);try self.save(command);if command.belongs(host:self.source.host,session:session),let response=try await connection.request(command.path,method:"POST",value:try command.body()) as? SystemRecord{try self.accept(command,response)}}
        }catch{/* Original secure journal remains if the host cannot confirm the same holder returned. */};await connection.close()}
    }
}

struct NativeSystemDesktops:View{
    @StateObject private var model:NativeSystemDesktopModel
    let onClose:()->Void
    init(source:PortalClient,pairingId:String,onClose:@escaping()->Void){_model=StateObject(wrappedValue:NativeSystemDesktopModel(source:source,pairingId:pairingId));self.onClose=onClose}
    var body:some View{NativeSystemDesktopView(model:model,onClose:onClose).onAppear{model.start()}.onDisappear{model.stop()}}
}
private struct NativeSystemDesktopView:View{
    @ObservedObject var model:NativeSystemDesktopModel
    let onClose:()->Void
    @State private var selected:SystemRecord?
    @State private var point=CGPoint(x:0.5,y:0.5)
    @State private var dragStart:CGPoint?
    @State private var text=""
    @State private var keys="ctrl+l"
    private var inputEnabled:Bool{model.editable&&model.frameId != nil}
    private func input(_ kind:String,_ fields:SystemRecord=[:])->SystemRecord{var value: SystemRecord=["kind":kind,"x":point.x,"y":point.y];for(key,item)in fields{value[key]=item};return value}
    var body:some View{NavigationStack{List{
        if !model.problem.isEmpty{Section{Text(model.problem).foregroundStyle(.red)}};if !model.notice.isEmpty{Section{Text(model.notice).font(.caption)}}
        if let pending=model.pending{Section("原操作待确认"){
            Text(pending.kind+" · "+pending.requestId).font(.caption).textSelection(.enabled);Button("读取原回执"){model.readReceipt()}
            if pending.kind=="input"{Button("保留未知事实，以新画面继续观察"){model.observeUnknown()}}
            if pending.kind=="close"{Button("继续同一原回交"){model.continueClose()}}
        }.disabled(model.busy)}
        if model.original==nil{Section("独立本机桌面授权"){
            Text("只控制准确已连接的Windows profile；不授予Shell、文件、Pi批准或新驱动权限。").font(.caption)
            ForEach(Array(model.rows.enumerated()),id:\.offset){_,row in Button(systemText(row,"deviceId")+" · "+systemText(row,"sessionId")){selected=row}.disabled(!model.editable||row["available"] as? Bool != true)}
            if model.rows.isEmpty && !model.busy{Text("此配对尚无本机桌面授权，由原主人单独分享。")}
        }}else{
            Section{Button("读取当前画面"){model.readFrame()}.disabled(!model.editable);Button("关闭并交回"){model.handBack()}.disabled(model.busy)}
            if let image=model.image,model.width>0,model.height>0{Section{GeometryReader{geometry in Image(uiImage:image).resizable().aspectRatio(model.width/model.height,contentMode:.fit).gesture(DragGesture(minimumDistance:0).onEnded{value in guard geometry.size.width>0,geometry.size.height>0 else{return};point=CGPoint(x:min(1,max(0,value.location.x/geometry.size.width)),y:min(1,max(0,value.location.y/geometry.size.height)))})}.aspectRatio(model.width/model.height,contentMode:.fit).accessibilityLabel("原Windows截图，轻点选定位置")}}
            Section("在当前截图选点后明确执行"){
                Text(String(format:"所选位置 %.3f, %.3f",point.x,point.y)).font(.caption)
                HStack{Button("左键"){model.input(input("click",["button":"left","count":1]))};Button("右键"){model.input(input("click",["button":"right","count":1]))};Button("双击"){model.input(input("click",["button":"left","count":2]))}}
                HStack{Button("设为拖拽起点"){dragStart=point};Button("拖至所选位置"){if let start=dragStart{model.input(["kind":"drag","x":start.x,"y":start.y,"toX":point.x,"toY":point.y]);dragStart=nil}}.disabled(dragStart==nil)}
                HStack{ForEach(["up","down","left","right"],id:\.self){direction in Button(["up":"上滚","down":"下滚","left":"左滚","right":"右滚"][direction]!){model.input(input("scroll",["direction":direction,"amount":3]))}}}
                TextField("输入到所选原位置",text:$text,axis:.vertical).lineLimit(2...5);Button("明确输入文字"){model.input(input("type",["text":text,"pressEnter":false]))}.disabled(text.utf16.count>4000)
                TextField("原组合键，如ctrl+l",text:$keys).textInputAutocapitalization(.never).autocorrectionDisabled();Button("明确发送组合键"){model.input(["kind":"shortcut","keys":keys])}
                Text("每次输入消耗原截图，随后读取新图；原驱动返回不代表业务动作完成，物理用户接管优先。").font(.caption)
            }.disabled(!inputEnabled)
        }
        if model.busy{Section{Text("正在处理原本机请求…").font(.caption)}}
    }.navigationTitle("本机应用接管").toolbar{ToolbarItem(placement:.cancellationAction){Button("云桌面"){onClose()}};ToolbarItem(placement:.primaryAction){Button("刷新授权"){model.refresh()}.disabled(model.busy)}}.onChange(of:model.frameId){_ in dragStart=nil}.alert("接管原Windows桌面",isPresented:Binding(get:{selected != nil},set:{if !$0{selected=nil}})){
        Button("确认接管"){if let row=selected{selected=nil;model.open(row)}};Button("返回",role:.cancel){selected=nil}
    }message:{Text((selected.map{systemText($0,"deviceId")+" / "+systemText($0,"sessionId")} ?? "原桌面")+"。原Pi输入将暂停，后续只操作准确profile，完成后关闭并交回。")}}
}
