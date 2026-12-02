import SwiftUI
import UIKit
import KadaKit

// Native forms/timeline adapted from fixed Rakazo Board/GroupPanel and the original Kada shared-work API.
// Source/license map: third_party/Rakazo/SHARED-WORK-SOURCES.json; third_party/Codync/MOBILE-SOURCES.json.
typealias SharedWorkRecord=[String:Any]
enum NativeWorkCategory:String,CaseIterable {case rooms,items}
private enum NativeWorkPresentation:String,CaseIterable{case list,board,table;var label:String{switch self{case .list:"列表";case .board:"看板";case .table:"表格"}}}
private func workText(_ value:SharedWorkRecord,_ key:String)->String{value[key] as? String ?? ""}
private func workYes(_ value:SharedWorkRecord,_ key:String)->Bool{value[key] as? Bool==true}
private func workRoleKey(_ value:SharedWorkRecord)->String{workText(value,"id")+":"+String(value["revision"] as? Int ?? 0)}
private func workRows(_ value:SharedWorkRecord,_ key:String)->[SharedWorkRecord]{value[key] as? [SharedWorkRecord] ?? []}
private func workNumber(_ value:SharedWorkRecord,_ key:String)throws->Int{guard let number=value[key] as? Int,number>0 else{throw PortalError("原版本不可用，请刷新。")};return number}
private func workUUID(_ id:String)throws->String{guard id.range(of:"^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$",options:.regularExpression) != nil else{throw PortalError("原共享资源身份不可用。")};return id}
private let sharedStatusNames=["open":"待办","parked":"搁置","done":"已完成"]
private let sharedPriorityNames=["low":"低","normal":"普通","high":"高","urgent":"紧急"]

@MainActor final class NativeSharedWorkModel:ObservableObject {
    let source:PortalClient;let pairingId:String
    var hostId:String{source.host.id}
    @Published private(set) var category:NativeWorkCategory = .rooms
    @Published private(set) var directory:[SharedWorkRecord]=[]
    @Published private(set) var planningProjects:[SharedWorkRecord]=[]
    @Published private(set) var workflowAvailable=false
    @Published private(set) var selected:String?
    @Published private(set) var value:SharedWorkRecord?
    @Published private(set) var runId:String?
    @Published private(set) var execution:SharedWorkRecord?
    @Published private(set) var busy=false
    @Published private(set) var pending:SharedWorkCommand?
    @Published private(set) var journalReady=true
    @Published var problem=""
    @Published private(set) var notice=""
    @Published var message=""
    @Published var member=""
    @Published private(set) var roomRevision:Int?
    @Published private(set) var draftReady=true
    @Published var sharedFile:URL?
    var foreground=true;var editing=false
    private var before:Int?
    private var active=true
    private var client:PortalClient?
    private var work:Task<Void,Never>?
    private var poll:Task<Void,Never>?
    private let store=DeviceStore()
    private let key:String
    init(source:PortalClient,pairingId:String){self.source=source;self.pairingId=pairingId;key="shared-work:\(source.host.id):\(source.host.accountId):\(source.host.deviceId):\(pairingId)";do{let raw=try store.draft(key);if !raw.isEmpty{let command=try JSONDecoder().decode(SharedWorkCommand.self,from:Data(raw.utf8));try command.validate();pending=command}}catch{journalReady=false;problem="原共享工作待续记录不可读，保留记录并停止新写入。"}}
    var editable:Bool{!busy&&pending==nil&&journalReady}
    private var prefix:String{category == .rooms ? "/remote/api/shared-rooms":"/remote/api/work-items"}
    func launch(_ action:@escaping @MainActor ()async throws->Void){guard active,!busy else{return};busy=true;problem=journalReady ? "":"原待续记录不可用，停止新写入。";work=Task{do{try await action()}catch is CancellationError{}catch{if active{problem=error.localizedDescription;if let status=(error as? PortalError)?.status,[401,403,404].contains(status){value=nil;execution=nil}}};if active{busy=false}}}
    private func original()throws->PortalClient{guard let client else{throw PortalError("原电脑连接不可用。")};return client}
    private func session()async throws->[String:Any]{let current=try await original().session();guard current["pairingId"] as? String==pairingId,current["accountId"] as? String==source.host.accountId,current["deviceId"] as? String==source.host.deviceId else{throw PortalError("原电脑或配对已变化，不向新身份续办。")};return current}
    func start(){guard client==nil else{return};launch{let fork=await self.source.fork();guard self.active else{await fork.close();return};self.client=fork;try await self.load();self.poll=Task{[weak self] in while !Task.isCancelled{do{try await Task.sleep(for:.seconds(2.5))}catch{return};guard let self,self.active else{return};if self.foreground && !self.busy && !self.editing{self.refresh()}}}}}
    func load()async throws{
        let current=try await session();var projects:[SharedWorkRecord]=[]
        if category == .items,current["workPlanning"] as? Bool==true{guard let rows=try await original().request("/remote/api/work-projects") as? [SharedWorkRecord] else{throw PortalError("原工作项项目目录不可用。")};projects=rows}
        let path=prefix;guard let list=try await original().request(path) as? [SharedWorkRecord] else{throw PortalError("原共享目录格式不可用。")};guard active else{return};directory=list;planningProjects=projects;workflowAvailable=current["workflowEditors"] as? Bool==true
        if let id=selected{let route=path+"/"+(try workUUID(id))+(category == .rooms && before != nil ? "?before=\(before!)":"");guard let detail=try await original().request(route) as? SharedWorkRecord else{throw PortalError("原共享内容不可用。")};guard active,selected==id else{return};value=detail;if category == .items,let run=runId{guard let result=try await original().request(path+"/"+id+"/runs/"+(try workUUID(run))) as? SharedWorkRecord else{throw PortalError("原执行结果不可用。")};if active && runId==run{execution=result}}}
    }
    func refresh(){launch{try await self.load()}}
    func selectCategory(_ category:NativeWorkCategory){guard !busy else{return};self.category=category;selected=nil;value=nil;runId=nil;execution=nil;before=nil;refresh()}
    func open(_ id:String){launch{_=try workUUID(id);self.selected=id;self.value=nil;self.runId=nil;self.execution=nil;self.before=nil;if self.category == .rooms{do{let raw=try self.store.draft(self.key+":draft:"+id);let draft:SharedWorkRecord;if raw.isEmpty{draft=[:]}else{guard let saved=try JSONSerialization.jsonObject(with:Data(raw.utf8)) as? SharedWorkRecord else{throw PortalError("原团队草稿不可读。")};draft=saved};self.message=workText(draft,"text");self.member=workText(draft,"memberId");self.roomRevision=draft["roomRevision"] as? Int;self.draftReady=true}catch{self.draftReady=false;self.message="";self.member="";self.roomRevision=nil;self.problem="原团队草稿不可读，保留原记录。"}};try await self.load()}}
    func openRun(_ id:String){launch{_=try workUUID(id);self.runId=id;self.execution=nil;try await self.load()}}
    func planningSnapshot(_ item:SharedWorkRecord)->SharedWorkRecord{guard workYes(item,"canPlan") else{return item};var value=item;value["roles"]=planningProjects.first{workText($0,"id")==workText(item,"projectId")}?["roles"] ?? [];return value}
    func directoryView(){guard !busy else{return};selected=nil;value=nil;runId=nil;execution=nil;before=nil}
    func itemView(){guard !busy else{return};runId=nil;execution=nil}
    func history(_ before:Int?){guard !busy else{return};self.before=before;refresh()}
    func saveDraft(){guard active,draftReady,category == .rooms,let id=selected else{return};if roomRevision==nil{roomRevision=value?["revision"] as? Int};var fields:SharedWorkRecord=["text":message,"memberId":member];if let roomRevision{fields["roomRevision"]=roomRevision};do{try store.draft(key+":draft:"+id,text:String(decoding:JSONSerialization.data(withJSONObject:fields,options:[.sortedKeys]),as:UTF8.self))}catch{problem=error.localizedDescription}}
    func chooseMember(_ id:String){member=id;roomRevision=value?["revision"] as? Int;saveDraft()}
    func adoptRoomRevision(){roomRevision=value?["revision"] as? Int;saveDraft()}
    func command(_ kind:String,fields:SharedWorkRecord,title:String,resourceId:String,runId:String?=nil)throws->SharedWorkCommand{
        let fromBoard=kind=="item-edit"&&category == .items&&selected==nil&&directory.contains{workText($0,"id")==resourceId&&workYes($0,"canEdit")&&($0["revision"] as? Int)==(fields["revision"] as? Int)}
        let creating=kind=="item-create"&&category == .items&&selected==nil&&pending==nil&&planningProjects.contains{workText($0,"id")==resourceId}
        guard active,!busy,journalReady,selected==resourceId||fromBoard||creating,runId==nil||self.runId==runId else{throw PortalError("原共享目标已变化，重新选择后再提交。")}
        let fingerprint=String(decoding:try JSONSerialization.data(withJSONObject:fields,options:[.sortedKeys,.withoutEscapingSlashes]),as:UTF8.self),request=try store.requestID(key+":intent:\(kind):\(resourceId):\(runId ?? "")",text:fingerprint);var body=fields;if kind != "run-control"{body["requestId"]=request}
        return try SharedWorkCommand(host:source.host,pairingId:pairingId,kind:kind,resourceId:resourceId,requestId:request,title:title,body:body,runId:runId)
    }
    func move(_ item:SharedWorkRecord,to status:String){guard editable else{return};do{guard category == .items,selected==nil,sharedStatusNames[status] != nil,status != workText(item,"status"),!workYes(item,"archived") else{throw PortalError("先处理原请求，并选择当前工作项的目标状态。")};let command=try command("item-edit",fields:["revision":try workNumber(item,"revision"),"status":status],title:"移动原工作项到"+sharedStatusNames[status]!,resourceId:workText(item,"id"));submit(command)}catch{problem=error.localizedDescription}}
    private func record(_ command:SharedWorkCommand)throws{guard journalReady else{throw PortalError("原请求记录尚未恢复。")};try store.draft(key,text:String(decoding:JSONEncoder().encode(command),as:UTF8.self));pending=command}
    private func clear(_ command:SharedWorkCommand)throws{try store.draft(key+":last",text:String(decoding:JSONEncoder().encode(command),as:UTF8.self));try store.draft(key,text:"");pending=nil}
    private func adoptRun(_ command:SharedWorkCommand,_ reply:SharedWorkRecord)throws{guard command.kind=="item-run"||command.kind=="run-confirm" else{return};let original=command.kind=="item-run" ? workText(reply,"taskId"):(command.runId ?? "");_=try workUUID(original);category = .items;selected=command.resourceId;runId=original;execution=nil;before=nil}
    private func finishIntent(_ command:SharedWorkCommand)throws{
        try store.finishRequestID(key+":intent:\(command.kind):\(command.resourceId):\(command.runId ?? "")",requestId:command.requestId)
        if command.kind=="room-message"{let body=try command.body(),draftKey=key+":draft:"+command.resourceId,raw=try store.draft(draftKey);if !raw.isEmpty,let draft=try JSONSerialization.jsonObject(with:Data(raw.utf8)) as? SharedWorkRecord,workText(draft,"text")==workText(body,"message"),workText(draft,"memberId")==workText(body,"memberId"),draft["roomRevision"] as? Int==body["roomRevision"] as? Int{try store.draft(draftKey,text:"{}")};if category == .rooms,selected==command.resourceId,message==workText(body,"message"),member==workText(body,"memberId"),roomRevision==body["roomRevision"] as? Int{message="";roomRevision=nil}}
    }
    private func receipt(_ command:SharedWorkCommand)async throws->SharedWorkRecord{guard let reply=try await original().request("/remote/api/shared-work-receipts",method:"POST",value:try command.query()) as? SharedWorkRecord,command.matchesReceipt(reply) else{throw PortalError("原回执目标不匹配，保留请求。")};return reply}
    func submit(_ command:SharedWorkCommand,completed:@escaping()->Void={}){launch{if let pending=self.pending{guard pending==command else{throw PortalError("先处理原请求，不替换目标或字段。")}};guard command.belongs(host:self.source.host,session:try await self.session()) else{throw PortalError("原电脑或配对已变化。")};try Task.checkCancellation();try self.record(command);try Task.checkCancellation()
        let accepted:SharedWorkRecord
        do{let result=try await self.original().request(try command.path(),method:command.method,value:try command.body());guard try command.accepts(result),let value=result as? SharedWorkRecord else{throw PortalError("原响应没有匹配的请求回执，结果待确认。")};accepted=value}
        catch let error as PortalError{if command.kind != "run-control",let status=error.status,(400..<500).contains(status),![408,429].contains(status){let reply=try await self.receipt(command);if reply["result"] is NSNull{try self.clear(command);throw error};guard try command.acceptsReceipt(reply),let original=reply["result"] as? SharedWorkRecord else{throw PortalError("原回执不匹配，保留原请求。")};accepted=original}else{throw error}}
        guard self.active else{return};try self.adoptRun(command,accepted);try self.finishIntent(command);try self.clear(command);self.notice=command.kind=="item-run" ? "已发起原任务准备，生成计划后需明确确认。":command.kind=="run-confirm" ? "原计划已确认，实际结果见此原运行。":command.kind=="item-create" ? "原工作项已创建；尚未启动执行。":"原请求已记录，执行结果另行读取。";completed();try await self.load()
    }}
    func readReceipt(){guard let command=pending else{return};launch{guard command.belongs(host:self.source.host,session:try await self.session()) else{throw PortalError("只能查询原配对的请求。")};let reply=try await self.receipt(command);if try command.acceptsReceipt(reply){guard let original=reply["result"] as? SharedWorkRecord else{throw PortalError("原回执不可读。")};try self.adoptRun(command,original);try self.finishIntent(command);try self.clear(command);self.notice="已找到原记录，没有再次派工或答复。";try await self.load()}else if command.kind=="run-control"{self.notice="原控制结果仍未知；当前状态："+workText(reply["observed"] as? SharedWorkRecord ?? [:],"control")+"。核对原执行后再决定。"}else if reply["result"] is NSNull{self.notice="尚无原记录，保留同一请求再明确续办。"}else{throw PortalError("原回执不匹配，保留请求。")}}}
    func stopWaiting(){guard !busy,let command=pending else{return};do{try clear(command);notice="仅结束本机等待，原记录保留；没有取消或重做原工作。"}catch{problem=error.localizedDescription}}
    func download(_ file:SharedWorkRecord,roomId:String){launch{_=try await self.session();let id=try workUUID(roomId);guard let path=file["href"] as? String,path.range(of:"^/remote/api/shared-rooms/"+id+"/attachments/[0-9]+/[0-9]+$",options:.regularExpression) != nil else{throw PortalError("原团队文件路径不匹配。")};let url=try await self.original().download(file);if self.active{self.sharedFile=url}}}
    func stop(){active=false;work?.cancel();poll?.cancel();let original=client;client=nil;Task{await original?.close()}}
}

private struct NativeWorkEdit:Identifiable{let id=UUID();let kind:String;let snapshot:SharedWorkRecord;let resourceId:String;var runId:String?;var child:SharedWorkRecord?}
private struct NativeWorkControl:Identifiable{let id=UUID();let command:SharedWorkCommand}
struct NativeSharedWorkView:View{
    @ObservedObject var model:NativeSharedWorkModel
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
    @State private var editor:NativeWorkEdit?
    @State private var control:NativeWorkControl?
    @State private var presentation:NativeWorkPresentation = .list
    @State private var workflows=false
    var body:some View{NavigationStack{
        VStack(spacing:8){
            Picker("共享资源",selection:Binding(get:{model.category},set:{model.selectCategory($0)})){Text("共享团队").tag(NativeWorkCategory.rooms);Text("工作项").tag(NativeWorkCategory.items)}.pickerStyle(.segmented).padding(.horizontal).disabled(model.busy)
            if !model.problem.isEmpty{Text(model.problem).foregroundStyle(.red).padding(.horizontal)};if !model.notice.isEmpty{Text(model.notice).font(.caption).padding(.horizontal)}
            List{if let pending=model.pending{Section("原结果待确认"){Text(pending.title);Text(pending.requestId).font(.caption).textSelection(.enabled);Button("读取原记录"){model.readReceipt()};Button("续办原请求"){model.submit(pending)};Button("仅结束本机等待，原记录保留"){model.stopWaiting()}}.disabled(model.busy)}
                if let value=model.value,model.selected != nil{if model.category == .rooms{room(value)}else if let execution=model.execution{run(execution,item:value)}else{item(value)}}else{directory()}
            }
            if model.category == .rooms,let room=model.value,workYes(room,"canSend"),model.selected != nil{composer(room)}
            if model.busy{ProgressView().accessibilityLabel("正在处理原共享请求")}
        }.navigationTitle("团队与工作项").toolbar{ToolbarItem(placement:.cancellationAction){Button("原电脑"){dismiss()}};ToolbarItemGroup(placement:.primaryAction){if model.workflowAvailable{Button("流程画布"){workflows=true}.disabled(model.busy)};Button("刷新"){model.refresh()}.disabled(model.busy)}}
        .onAppear{model.foreground=phase == .active;model.start()}.onChange(of:phase){_,value in model.foreground=value == .active}
        .sheet(item:$editor){edit in NativeWorkEditor(model:model,edit:edit).onAppear{model.editing=true}.onDisappear{model.editing=false}}
        .fullScreenCover(isPresented:$workflows){NativeWorkflowEditorsView(source:model.source,pairingId:model.pairingId).onAppear{model.editing=true}.onDisappear{model.editing=false}}
        .sheet(item:Binding(get:{model.sharedFile.map(NativeWorkFile.init)},set:{if $0==nil{model.sharedFile=nil}})){file in NativeWorkShare(file:file.url)}
        .alert(item:$control){value in Alert(title:Text("控制这个原执行"),message:Text("仅按原控制版本操作，不启动替代执行。取消可能停止尚未交付的工作。"),primaryButton:.destructive(Text("确认本次控制")){model.submit(value.command)},secondaryButton:.cancel())}
    }}
    @ViewBuilder private func directory()->some View{
        if model.category == .items{Section{Picker("工作项视图",selection:$presentation){ForEach(NativeWorkPresentation.allCases,id:\.self){Text($0.label).tag($0)}}.pickerStyle(.segmented)
            if !model.planningProjects.isEmpty{Menu("创建工作项"){ForEach(Array(model.planningProjects.enumerated()),id:\.offset){_,project in Button(workText(project,"project")){editor = .init(kind:"item-create",snapshot:["title":"","objective":"","status":"open","priority":"normal","dueDate":NSNull(),"dueAt":NSNull(),"timeZone":TimeZone.current.identifier,"roles":workRows(project,"roles")],resourceId:workText(project,"id"))}}}.disabled(!model.editable)}
        }}
        if model.category == .items,presentation == .board{Section{board()}}
        else if model.category == .items,presentation == .table{Section{table()}}
        else{ForEach(Array(model.directory.enumerated()),id:\.offset){_,row in Button{model.open(workText(row,"id"))}label:{VStack(alignment:.leading){Text(workText(row,"title"));if model.category == .items{Text((sharedStatusNames[workText(row,"status")] ?? "")+" · "+(sharedPriorityNames[workText(row,"priority")] ?? "")).font(.caption)}}}.disabled(model.busy)}}
        if model.directory.isEmpty{Text("当前原配对没有获授权的共享资源。")}
    }
    // Rakazo BoardColumns/TicketTable; state moves use the existing exact paired item-edit command.
    private func board()->some View{ScrollView(.horizontal){HStack(alignment:.top,spacing:12){ForEach(["open","parked","done"],id:\.self){status in
        let cards=model.directory.filter{workText($0,"status")==status}
        VStack(alignment:.leading,spacing:10){Text(sharedStatusNames[status]!+" · \(cards.count)").font(.headline)
            ForEach(Array(cards.enumerated()),id:\.offset){_,card in VStack(alignment:.leading,spacing:6){
                Button{model.open(workText(card,"id"))}label:{Text(workText(card,"title")).multilineTextAlignment(.leading).lineLimit(3)}.disabled(model.busy)
                Text((sharedPriorityNames[workText(card,"priority")] ?? "")+(workYes(card,"overdue") ? " · 已逾期":"")+(workYes(card,"archived") ? " · 已归档":"")).font(.caption)
                if let assignee=card["assignee"] as? SharedWorkRecord{Text(workText(assignee,"name")).font(.caption)}
                let date=workText(card,"dueDate").isEmpty ? workText(card,"dueAt"):workText(card,"dueDate")
                if !date.isEmpty{Text(date+" · "+workText(card,"timeZone")).font(.caption)}
                moveMenu(card)
            }.frame(maxWidth:.infinity,alignment:.leading).padding(12).background(.background,in:RoundedRectangle(cornerRadius:10)).overlay(RoundedRectangle(cornerRadius:10).stroke(Color(uiColor:.separator)))}
            if cards.isEmpty{Text("此状态暂无工作项").font(.caption).foregroundStyle(.secondary)}
        }.frame(width:240,alignment:.leading)
    }}}}
    private func table()->some View{ScrollView(.horizontal){Grid(alignment:.leading,horizontalSpacing:18,verticalSpacing:10){
        GridRow{Text("工作项").frame(width:200,alignment:.leading);Text("状态").frame(width:85,alignment:.leading);Text("负责人").frame(width:100,alignment:.leading);Text("优先级").frame(width:65,alignment:.leading);Text("截止").frame(width:170,alignment:.leading);Text("操作")}.font(.caption.bold())
        ForEach(Array(model.directory.enumerated()),id:\.offset){_,card in GridRow{
            Button{model.open(workText(card,"id"))}label:{Text(workText(card,"title")).lineLimit(2).multilineTextAlignment(.leading).frame(width:200,alignment:.leading)}.disabled(model.busy)
            Text((sharedStatusNames[workText(card,"status")] ?? workText(card,"status"))+(workYes(card,"archived") ? " · 已归档":"")).frame(width:85,alignment:.leading)
            Text((card["assignee"] as? SharedWorkRecord).map{workText($0,"name")} ?? "—").frame(width:100,alignment:.leading)
            Text(sharedPriorityNames[workText(card,"priority")] ?? "").frame(width:65,alignment:.leading)
            Text((workText(card,"dueDate").isEmpty ? workText(card,"dueAt"):workText(card,"dueDate"))+(workYes(card,"overdue") ? " · 已逾期":"")).frame(width:170,alignment:.leading)
            moveMenu(card)
        }}
    }.font(.callout)}}
    private func moveMenu(_ card:SharedWorkRecord)->some View{Menu("移动到"){ForEach(["open","parked","done"].filter{$0 != workText(card,"status")},id:\.self){status in Button(sharedStatusNames[status]!){model.move(card,to:status)}}}.disabled(!model.editable||!workYes(card,"canEdit")||workYes(card,"archived"))}
    @ViewBuilder private func room(_ room:SharedWorkRecord)->some View{
        Section{Button("团队目录"){model.directoryView()}.disabled(model.busy);Text(workText(room,"title")).font(.headline);Text("上次读取团队修订 \(room["revision"] as? Int ?? 0)").font(.caption)}
        ForEach(Array(workRows(room,"messages").enumerated()),id:\.offset){_,message in Section{Text(workText(message,"name")).font(.caption);Text(workText(message,"text")).textSelection(.enabled);ForEach(Array(workRows(message,"attachments").filter{!workText($0,"href").isEmpty}.enumerated()),id:\.offset){_,file in Button("下载 / 分享 "+workText(file,"name")){model.download(file,roomId:workText(room,"id"))}.disabled(model.busy)}}}
        Section{if let before=room["nextBefore"] as? Int{Button("更早消息"){model.history(before)}.disabled(model.busy)};Button("最新消息"){model.history(nil)}.disabled(model.busy)}
    }
    private func composer(_ room:SharedWorkRecord)->some View{VStack(spacing:6){
        Picker("原接收成员",selection:Binding(get:{model.member},set:{model.chooseMember($0)})){Text("明确选择原成员").tag("");ForEach(Array(workRows(room,"members").enumerated()),id:\.offset){_,member in Text(workText(member,"name")+" · 修订 \(member["revision"] as? Int ?? 0)").tag(workText(member,"id"))}}.disabled(!model.editable||!model.draftReady)
        TextField("给这个原团队的消息",text:$model.message,axis:.vertical).lineLimit(1...4).textFieldStyle(.roundedBorder).disabled(!model.editable||!model.draftReady).onChange(of:model.message){_,_ in model.saveDraft()}
        if let revision=model.roomRevision,revision != room["revision"] as? Int{Text("团队已变化，核对当前成员后再采用当前修订。").font(.caption);Button("已核对，使用当前团队修订"){model.adoptRoomRevision()}.disabled(!model.editable)}
        Button("交给所选原成员"){do{guard let revision=model.roomRevision else{throw PortalError("先核对原团队修订。")};let command=try model.command("room-message",fields:["memberId":model.member,"roomRevision":revision,"message":model.message],title:"向原团队发送",resourceId:workText(room,"id"));model.submit(command)}catch{model.problem=error.localizedDescription}}.buttonStyle(.borderedProminent).disabled(!model.editable||!model.draftReady||model.message.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty||model.roomRevision != room["revision"] as? Int||!workRows(room,"members").contains{workText($0,"id")==model.member})
    }.padding(.horizontal)}
    @ViewBuilder private func item(_ item:SharedWorkRecord)->some View{
        Section{Button("工作项目录"){model.directoryView()}.disabled(model.busy);Text(workText(item,"title")).font(.headline);Text(workText(item,"objective")).textSelection(.enabled);Text((sharedStatusNames[workText(item,"status")] ?? "")+" · "+(sharedPriorityNames[workText(item,"priority")] ?? "")+(workYes(item,"overdue") ? " · 已逾期":""));Text("截止："+(workText(item,"dueDate").isEmpty ? workText(item,"dueAt"):workText(item,"dueDate"))+" · "+workText(item,"timeZone")).font(.caption);Text("工作项完成是规划状态，关联执行以各自实际结果为准。").font(.caption);if workYes(item,"canEdit"){Button("编辑原工作项"){editor = .init(kind:"item-edit",snapshot:model.planningSnapshot(item),resourceId:workText(item,"id"))}.disabled(!model.editable)}}
        if workYes(item,"canStart"){Section{Button("生成执行计划"){do{let command=try model.command("item-run",fields:["revision":try workNumber(item,"revision")],title:"为此工作项生成执行计划",resourceId:workText(item,"id"));model.submit(command)}catch{model.problem=error.localizedDescription}}.disabled(!model.editable);Text("先准备原任务计划；明确确认计划和预算后才执行。").font(.caption)}}
        Section("关联原执行"){ForEach(Array(workRows(item,"runs").enumerated()),id:\.offset){_,run in Button{model.openRun(workText(run,"id"))}label:{VStack(alignment:.leading){Text(workText(run,"status")+" · 原工作项修订 \(run["revision"] as? Int ?? 0)");Text(["summary","question","reason"].map{workText(run,$0)}.first{!$0.isEmpty} ?? "")}}.disabled(model.busy)}}
    }
    @ViewBuilder private func run(_ run:SharedWorkRecord,item:SharedWorkRecord)->some View{
        Section{Button("原工作项"){model.itemView()}.disabled(model.busy);Text(workText(run,"status")).font(.headline);Text(workText(run,"objective"));Text(workText(run,"summary").isEmpty ? workText(run,"reason"):workText(run,"summary")).textSelection(.enabled);Text(workText(run,"question"));let question=run["userQuestion"] as? SharedWorkRecord ?? [:];if question["credential"] != nil||question["browserSignIn"] != nil{Text("受保护输入和网页登录在原本机主人入口处理。")}else if !(workText(run,"answerVersion")).isEmpty{Button("答复这个原问题"){editor = .init(kind:"run-answer",snapshot:run,resourceId:workText(item,"id"),runId:workText(run,"id"))}.disabled(!model.editable)}}
        if let brief=run["brief"] as? SharedWorkRecord{Section("原执行计划"){Text(workText(brief,"outcome"));ForEach(["deliverables","inputs","scope","assumptions","questions"],id:\.self){key in ForEach(Array((brief[key] as? [String] ?? []).enumerated()),id:\.offset){_,text in Text(text)}};ForEach(Array(workRows(brief,"criteria").enumerated()),id:\.offset){_,criterion in Text("验收："+workText(criterion,"text"))};if let budget=brief["budget"] as? SharedWorkRecord{Text("总预算USD \(budget["maxEstimatedCostUsd"] as? Double ?? 0) · 时长 \(budget["maxDurationMs"] as? Int ?? 0) ms"+(budget["maxTotalTokens"].map{" · \($0) tokens"} ?? "")).font(.caption)};if workYes(run,"canConfirm"){Button("确认此计划与总预算，开始执行"){do{let command=try model.command("run-confirm",fields:["revision":try workNumber(brief,"revision"),"digest":workText(run,"briefDigest")],title:"确认本次原计划与预算",resourceId:workText(item,"id"),runId:workText(run,"id"));model.submit(command)}catch{model.problem=error.localizedDescription}}.disabled(!model.editable)}}}
        Section("原计划"){ForEach(Array(workRows(run,"steps").enumerated()),id:\.offset){_,step in Text(workText(step,"title")+" · "+workText(step,"status"))}}
        Section("原子任务问题"){ForEach(Array(workRows(run,"childQuestions").enumerated()),id:\.offset){_,question in VStack(alignment:.leading){Text(workText(question,"name"));Text(workText(question,"text"));if question["childId"] is Int,question["questionId"] is String{Button("答复此子任务"){editor = .init(kind:"child-answer",snapshot:run,resourceId:workText(item,"id"),runId:workText(run,"id"),child:question)}.disabled(!model.editable)}}}}
        Section{ForEach((run["controls"] as? [String] ?? []).filter{["pause","continue","cancel"].contains($0)},id:\.self){action in Button(["pause":"暂停","continue":"继续","cancel":"取消原执行"][action]!){do{let command=try model.command("run-control",fields:["action":action,"version":workText(run,"controlVersion")],title:"控制原执行",resourceId:workText(item,"id"),runId:workText(run,"id"));control = .init(command:command)}catch{model.problem=error.localizedDescription}}.disabled(!model.editable)}}
    }
}

private struct NativeWorkEditor:View{
    @ObservedObject var model:NativeSharedWorkModel;let edit:NativeWorkEdit
    @Environment(\.dismiss) private var dismiss
    @State private var title:String;@State private var objective:String;@State private var status:String;@State private var priority:String;@State private var deadline:String;@State private var zone:String;@State private var answer="";@State private var problem=""
    @State private var assignee:String;@State private var archived:Bool
    private var planning:Bool{edit.kind=="item-create"||workYes(edit.snapshot,"canPlan")}
    private var roles:[SharedWorkRecord]{var rows=workRows(edit.snapshot,"roles");if let original=edit.snapshot["assignee"] as? SharedWorkRecord,!rows.contains(where:{workRoleKey($0)==workRoleKey(original)}){rows.append(original)};return rows}
    init(model:NativeSharedWorkModel,edit:NativeWorkEdit){self.model=model;self.edit=edit;let value=edit.snapshot;_title=State(initialValue:workText(value,"title"));_objective=State(initialValue:workText(value,"objective"));_status=State(initialValue:workText(value,"status"));_priority=State(initialValue:workText(value,"priority"));_deadline=State(initialValue:workText(value,"dueDate").isEmpty ? workText(value,"dueAt"):workText(value,"dueDate"));_zone=State(initialValue:workText(value,"timeZone"));_assignee=State(initialValue:(value["assignee"] as? SharedWorkRecord).map(workRoleKey) ?? "");_archived=State(initialValue:workYes(value,"archived"))}
    var body:some View{NavigationStack{Form{if !problem.isEmpty{Text(problem).foregroundStyle(.red)};if !model.problem.isEmpty{Text(model.problem).foregroundStyle(.red)};Section{
        if planning{Picker("分派助手",selection:$assignee){Text("未分派").tag("");ForEach(Array(roles.enumerated()),id:\.offset){_,role in Text(workText(role,"name")+" · 修订 \(role["revision"] as? Int ?? 0)").tag(workRoleKey(role))}};if edit.kind=="item-edit"{Toggle("归档",isOn:$archived)}}
        if edit.kind=="item-edit"||edit.kind=="item-create"{TextField("名称",text:$title);TextField("工作要求",text:$objective,axis:.vertical).lineLimit(3...10);Picker("规划状态",selection:$status){ForEach(["open","parked","done"],id:\.self){Text(sharedStatusNames[$0]!).tag($0)}};Picker("优先级",selection:$priority){ForEach(["low","normal","high","urgent"],id:\.self){Text(sharedPriorityNames[$0]!).tag($0)}};TextField("截止日期或带时区的时刻；空白清除",text:$deadline).textInputAutocapitalization(.never);TextField("IANA 时区",text:$zone).textInputAutocapitalization(.never);Text(edit.kind=="item-create" ? "只保存工作项规划；不会启动执行。":"保留原修订保存；冲突时不会覆盖他人改动。").font(.caption)}else{Text(edit.child.map{workText($0,"text")} ?? workText(edit.snapshot,"question"));TextField("本次原答复",text:$answer,axis:.vertical).lineLimit(3...10)}
    }.disabled(!model.editable)}.navigationTitle(edit.kind=="item-create" ? "创建工作项":edit.kind=="item-edit" ? "编辑原修订":"答复原问题").toolbar{ToolbarItem(placement:.cancellationAction){Button("返回"){dismiss()}.disabled(model.busy)};ToolbarItem(placement:.confirmationAction){Button("提交原请求"){do{problem="";let command=try model.command(edit.kind,fields:fields(),title:edit.kind=="item-create" ? "创建原项目工作项":edit.kind=="item-edit" ? "编辑原工作项":"答复原执行问题",resourceId:edit.resourceId,runId:edit.runId);model.submit(command){dismiss()}}catch{problem=error.localizedDescription}}.disabled(!model.editable)}}}}
    private func fields()throws->SharedWorkRecord{let value=edit.snapshot;if edit.kind=="item-edit"||edit.kind=="item-create"{guard !title.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,!objective.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else{throw PortalError("填写名称与工作要求。")};let day=deadline.range(of:"^[0-9]{4}-[0-9]{2}-[0-9]{2}$",options:.regularExpression) != nil;var fields:SharedWorkRecord=["title":title,"objective":objective,"status":status,"priority":priority,"dueDate":day ? deadline as Any:NSNull(),"dueAt":!deadline.isEmpty && !day ? deadline as Any:NSNull(),"timeZone":zone];if edit.kind=="item-edit"{fields["revision"]=try workNumber(value,"revision")};if planning{if assignee.isEmpty{fields["assignee"]=NSNull()}else{guard let role=roles.first(where:{workRoleKey($0)==assignee}),let id=role["id"] as? String else{throw PortalError("原分派助手已变化，保留输入并重新选择。")};fields["assignee"]=["id":id,"revision":try workNumber(role,"revision")]};if edit.kind=="item-edit"{fields["archived"]=archived}};return fields};if edit.kind=="run-answer"{return ["answer":answer,"version":workText(value,"answerVersion")]};guard let child=edit.child,let id=child["childId"] as? Int else{throw PortalError("原子任务身份不可用。")};return ["answer":answer,"childId":id,"questionId":workText(child,"questionId")]}
}
private struct NativeWorkFile:Identifiable{let url:URL;var id:URL{url};init(_ url:URL){self.url=url}}
private struct NativeWorkShare:UIViewControllerRepresentable{let file:URL;func makeUIViewController(context:Context)->UIActivityViewController{UIActivityViewController(activityItems:[file],applicationActivities:nil)};func updateUIViewController(_ controller:UIActivityViewController,context:Context){}}
