import SwiftUI
import CryptoKit
import KadaKit

// OpenMaus model/MCP settings adapted to original native project grants, CAS and Keychain drafts.
// Fixed source/license: third_party/OpenMausBot/NATIVE-PROJECT-SETTINGS-SOURCES.json.
private typealias ProjectRecord=[String:Any]
private func psText(_ value:ProjectRecord,_ key:String)->String{value[key] as? String ?? ""}
private func psRows(_ value:ProjectRecord,_ key:String)->[ProjectRecord]{value[key] as? [ProjectRecord] ?? []}
private func psJSON(_ value:Any)throws->String{String(decoding:try JSONSerialization.data(withJSONObject:value,options:[.fragmentsAllowed,.sortedKeys,.withoutEscapingSlashes]),as:UTF8.self)}
private func psObject(_ value:Data)throws->ProjectRecord{guard let object=try JSONSerialization.jsonObject(with:value) as? ProjectRecord else{throw PortalError("原项目配置草稿不可读。")};return object}
private func psEncode(_ value:ProjectRecord)throws->Data{try JSONSerialization.data(withJSONObject:value,options:[.sortedKeys,.withoutEscapingSlashes])}
private func psHash(_ value:String)->String{SHA256.hash(data:Data(value.utf8)).map{String(format:"%02x",$0)}.joined()}
struct NativeProjectSettingsEdit:Codable,Identifiable{let id:String;let projectId:String;let kind:String;let snapshot:Data;var fields:Data}

@MainActor final class NativeProjectSettingsModel:ObservableObject{
    let source:PortalClient;let pairingId:String;var hostId:String{source.host.id}
    @Published private(set) var projects:[[String:Any]]=[]
    @Published private(set) var selectedProject:String?
    @Published private(set) var state:[String:Any]=[:]
    @Published private(set) var busy=false
    @Published private(set) var pending:ProjectSettingsCommand?
    @Published var editor:NativeProjectSettingsEdit?
    @Published var problem=""
    @Published private(set) var notice=""
    private var journalReady=true;var foreground=true
    private var active=true;private var client:PortalClient?;private var work:Task<Void,Never>?;private var poll:Task<Void,Never>?
    private let store=DeviceStore();private let key:String
    init(source:PortalClient,pairingId:String){self.source=source;self.pairingId=pairingId;key="project-settings:\(source.host.id):\(source.host.accountId):\(source.host.deviceId):\(pairingId)";do{let raw=try store.draft(key);if !raw.isEmpty{let command=try JSONDecoder().decode(ProjectSettingsCommand.self,from:Data(raw.utf8));try command.validate();pending=command}}catch{journalReady=false;problem="原项目配置日志不可读，保留记录并停止新写入。"}}
    var editable:Bool{active && !busy && journalReady && pending==nil}
    private func original()throws->PortalClient{guard let client else{throw PortalError("原电脑连接尚不可用。")};return client}
    func attempt(_ action:()throws->Void){do{try action()}catch{problem=error.localizedDescription}}
    func launch(_ action:@escaping @MainActor ()async throws->Void){guard active,!busy else{return};busy=true;problem="";work=Task{do{try await action()}catch is CancellationError{}catch{if active{problem=error.localizedDescription}};if active{busy=false}}}
    private func session()async throws->ProjectRecord{let value=try await original().session();guard value["accountId"] as? String==source.host.accountId,value["deviceId"] as? String==source.host.deviceId,value["pairingId"] as? String==pairingId else{throw PortalError("原电脑或配对身份已经变化。")};return value}
    func start(){guard client==nil else{return};launch{let fork=await self.source.fork();guard self.active else{await fork.close();return};self.client=fork;try await self.load();self.poll=Task{[weak self] in while !Task.isCancelled{do{try await Task.sleep(for:.seconds(3.5))}catch{return};guard let self,self.active else{return};if self.foreground && !self.busy && self.editor==nil{self.refresh()}}}}}
    private func load()async throws{
        _=try await session();guard let rows=try await original().request("/remote/api/settings-projects") as? [ProjectRecord],rows.allSatisfy({ProjectSettingsCommand.hash(psText($0,"id"))}) else{throw PortalError("原项目目录格式不可用。")};try Task.checkCancellation();guard active else{return};projects=rows;guard let id=selectedProject else{return};guard rows.contains(where:{psText($0,"id")==id}) else{state=[:];throw PortalError("原项目配置授权已撤回。")}
        guard let value=try await original().request("/remote/api/settings-projects/"+id+"/state") as? ProjectRecord,psText(value,"projectId")==id,let model=value["model"] as? ProjectRecord,let mcp=value["mcp"] as? ProjectRecord,ProjectSettingsCommand.hash(psText(model,"version")),ProjectSettingsCommand.hash(psText(mcp,"version")) else{throw PortalError("原项目设置版本不可用。")};try Task.checkCancellation();if active && selectedProject==id{state=value}
    }
    func refresh(){guard editor==nil else{return};launch{try await self.load()}}
    func choose(_ id:String){guard !busy,editor==nil,ProjectSettingsCommand.hash(id) else{return};selectedProject=id;state=[:];refresh()}
    func back(){guard !busy,editor==nil else{return};selectedProject=nil;state=[:]}
    private func draftSlot(_ project:String,_ kind:String)->String{key+":editor:"+project+":"+kind}
    func edit(_ kind:String){attempt{guard editable,let project=selectedProject,["model","mcp-tools"].contains(kind),let snapshot=state[kind=="model" ? "model":"mcp"] as? ProjectRecord else{throw PortalError("先读取原项目设置。")};let raw=try store.draft(draftSlot(project,kind));if !raw.isEmpty{let draft=try JSONDecoder().decode(NativeProjectSettingsEdit.self,from:Data(raw.utf8));guard draft.projectId==project,draft.kind==kind else{throw PortalError("原配置草稿目标不符。")};_=try psObject(draft.fields);_=try psObject(draft.snapshot);editor=draft;return}
        let field=kind=="model" ? "model":"tools",fields:ProjectRecord=["version":snapshot["version"] ?? NSNull(),field:snapshot[kind=="model" ? "override":"tools"] ?? NSNull()],draft=NativeProjectSettingsEdit(id:UUID().uuidString,projectId:project,kind:kind,snapshot:try psEncode(snapshot),fields:try psEncode(fields));try saveDraft(draft);editor=draft
    }}
    private func saveDraft(_ draft:NativeProjectSettingsEdit)throws{try store.draft(draftSlot(draft.projectId,draft.kind),text:String(decoding:JSONEncoder().encode(draft),as:UTF8.self))}
    func fields()->[String:Any]{do{if let editor{return try psObject(editor.fields)}}catch{problem=error.localizedDescription};return [:]}
    func snapshot()->[String:Any]{do{if let editor{return try psObject(editor.snapshot)}}catch{problem=error.localizedDescription};return [:]}
    func change(_ name:String,_ value:Any){attempt{guard editable,var draft=editor,name==(draft.kind=="model" ? "model":"tools") else{return};var fields=try psObject(draft.fields);fields[name]=value;draft.fields=try psEncode(fields);try saveDraft(draft);editor=draft}}
    private func intent(_ project:String,_ kind:String,_ fields:ProjectRecord)throws->String{key+":intent:"+project+":"+kind+":"+psHash(try psJSON(fields))}
    func save(){attempt{guard editable,let draft=editor,selectedProject==draft.projectId else{throw PortalError("原项目选择已变化。")};let fields=try psObject(draft.fields),request=try store.requestID(intent(draft.projectId,draft.kind,fields),text:psJSON(fields));var body=fields;body["requestId"]=request;submit(try ProjectSettingsCommand(host:source.host,pairingId:pairingId,projectId:draft.projectId,kind:draft.kind,requestId:request,body:body))}}
    private func clear(_ command:ProjectSettingsCommand)throws{try store.draft(key+":last",text:String(decoding:JSONEncoder().encode(command),as:UTF8.self));try store.draft(key,text:"");pending=nil}
    private func finish(_ command:ProjectSettingsCommand)throws{
        let fields=try command.body().filter{$0.key != "requestId"};try store.finishRequestID(intent(command.projectId,command.kind,fields),requestId:command.requestId);let slot=draftSlot(command.projectId,command.kind),raw=try store.draft(slot)
        if !raw.isEmpty{let saved=try JSONDecoder().decode(NativeProjectSettingsEdit.self,from:Data(raw.utf8));if try psJSON(psObject(saved.fields))==psJSON(fields){try store.draft(slot,text:"")}}
        if let draft=editor,draft.projectId==command.projectId,draft.kind==command.kind,try psJSON(psObject(draft.fields))==psJSON(fields){editor=nil}
        try clear(command);notice="原项目设置已记录；已有会话仍用原模型与工具范围。"
    }
    private func receipt(_ command:ProjectSettingsCommand)async throws->ProjectRecord{guard let value=try await original().request(command.receiptPath,method:"POST",value:try command.query()) as? ProjectRecord,command.matchesReceipt(value) else{throw PortalError("原设置回执身份不匹配。")};return value}
    func submit(_ command:ProjectSettingsCommand){launch{
        guard self.journalReady,self.pending==nil||self.pending==command,command.belongs(host:self.source.host,session:try await self.session()) else{throw PortalError("先处理原配置请求或恢复原配对。")};try Task.checkCancellation();try self.store.draft(self.key,text:String(decoding:JSONEncoder().encode(command),as:UTF8.self));self.pending=command;try Task.checkCancellation()
        do{let value=try await self.original().request(try command.path(),method:"POST",value:try command.body());guard command.accepts(value) else{throw PortalError("原配置响应未匹配，保留原请求。")}}
        catch let error as PortalError{if let status=error.status,(400..<500).contains(status),![408,429].contains(status){let value=try await self.receipt(command);if value["result"] is NSNull{try self.clear(command);throw error};guard command.acceptsReceipt(value) else{throw PortalError("原配置回执未匹配。")}}else{throw error}}
        guard self.active else{return};try self.finish(command);try await self.load()
    }}
    func readReceipt(){guard let command=pending else{return};launch{guard command.belongs(host:self.source.host,session:try await self.session()) else{throw PortalError("只能查询原配对的记录。")};let value=try await self.receipt(command);guard self.active else{return};if command.acceptsReceipt(value){try self.finish(command);try await self.load()}else if value["result"] is NSNull{self.notice="尚无原记录，保留原请求供明确续办。"}else{throw PortalError("原配置记录未匹配。")}}}
    func stopWaiting(){guard !busy,let pending else{return};attempt{try clear(pending);notice="仅结束本机等待；原请求、草稿及宿主记录仍保留。"}}
    func discard(){attempt{guard editable,let draft=editor else{return};try store.draft(draftSlot(draft.projectId,draft.kind),text:"");editor=nil;refresh()}}
    func stop(){active=false;work?.cancel();poll?.cancel();let original=client;client=nil;Task{await original?.close()}}
}

struct NativeProjectSettingsView:View{
    @ObservedObject var model:NativeProjectSettingsModel
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
    var body:some View{NavigationStack{List{
        if !model.problem.isEmpty{Text(model.problem).foregroundStyle(.red)}
        if !model.notice.isEmpty{Text(model.notice).font(.caption)}
        if let command=model.pending{Section("原配置结果待确认"){Text(command.kind+" · "+command.requestId).font(.caption);Button("读取原回执"){model.readReceipt()};Button("续办原请求"){model.submit(command)};Button("仅结束本机等待"){model.stopWaiting()}}.disabled(model.busy)}
        if model.selectedProject==nil{Section("授权项目"){ForEach(Array(model.projects.enumerated()),id:\.offset){_,row in Button(psText(row,"project")){model.choose(psText(row,"id"))}.disabled(model.busy)};if model.projects.isEmpty{Text("此原配对尚无项目配置授权。")}}}
        else{Section{Button("项目目录"){model.back()}.disabled(model.busy);Text(psText(model.projects.first{psText($0,"id")==model.selectedProject} ?? [:],"project")).font(.caption)}
            if let value=model.state["model"] as? ProjectRecord{Section("默认模型"){Text((try? psJSON(value["selected"] ?? NSNull())) ?? "原模型不可用");Button("选择项目模型"){model.edit("model")}.disabled(!model.editable);Text("仅选择宿主已有成功检查的模型；不自动探测或切换正在运行的会话。").font(.caption)}}
            if let value=model.state["mcp"] as? ProjectRecord{Section("MCP 工具范围"){Text(value["tools"] is NSNull ? "跟随宿主已启用工具":"明确选择 \((value["tools"] as? [Any])?.count ?? 0) 项");Button("选择项目工具"){model.edit("mcp-tools")}.disabled(!model.editable)}}
        }
        if model.busy{ProgressView()}
    }.navigationTitle("项目配置").toolbar{ToolbarItem(placement:.cancellationAction){Button("原电脑"){dismiss()}};ToolbarItem(placement:.primaryAction){Button("刷新"){model.refresh()}.disabled(model.busy||model.editor != nil)}}.onAppear{model.foreground=phase == .active;model.start()}.onChange(of:phase){_,value in model.foreground=value == .active}.sheet(item:$model.editor){_ in NativeProjectSettingsEditor(model:model)}}
}
private struct NativeProjectSettingsEditor:View{
    @ObservedObject var model:NativeProjectSettingsModel
    @Environment(\.dismiss) private var dismiss
    private var fields:ProjectRecord{model.fields()}
    private var snapshot:ProjectRecord{model.snapshot()}
    private func chosen(_ value:Any)->Bool{(try? psJSON(fields["model"] ?? NSNull()))==(try? psJSON(value))}
    private func setTool(_ connection:String,_ name:String,_ enabled:Bool){var tools=fields["tools"] as? [[String:String]] ?? [];tools.removeAll{$0["id"]==connection&&$0["tool"]==name};if enabled{tools.append(["id":connection,"tool":name])};model.change("tools",tools)}
    var body:some View{NavigationStack{Form{
        if !model.problem.isEmpty{Text(model.problem).foregroundStyle(.red)}
        if model.editor?.kind=="model"{
            Section("原项目模型"){Text("原选择："+((try? psJSON(fields["model"] ?? NSNull())) ?? "不可用")).font(.caption);Button("使用宿主默认模型"){model.change("model",NSNull())}
                ForEach(Array(psRows(snapshot,"catalog").enumerated()),id:\.offset){_,row in let value:ProjectRecord=["provider":psText(row,"provider"),"modelId":psText(row,"modelId")],available=psText(row,"checkStatus")=="available";Button{model.change("model",value)}label:{HStack{VStack(alignment:.leading){Text(psText(row,"name"));Text(psText(row,"provider")+(available ? "":" · 需宿主检查")).font(.caption)};Spacer();if chosen(value){Image(systemName:"checkmark")}}}.disabled(!available)}
            }
        }else{
            Section("选择方式"){Toggle("跟随宿主当前及以后明确启用的工具",isOn:Binding(get:{fields["tools"] is NSNull},set:{model.change("tools",$0 ? NSNull():[[String:String]]() as Any)}))}
            if !(fields["tools"] is NSNull){Section("原已选工具"){ForEach(Array((fields["tools"] as? [[String:String]] ?? []).enumerated()),id:\.offset){_,row in Button("移除 "+(row["id"] ?? "")+" / "+(row["tool"] ?? "")){setTool(row["id"] ?? "",row["tool"] ?? "",false)}};Text("空选择表示不分配 MCP 工具，失效的原选择不会自动替换。").font(.caption)}
                ForEach(Array(psRows(snapshot,"connections").enumerated()),id:\.offset){_,connection in Section(psText(connection,"id")){ForEach(Array(psRows(connection,"tools").enumerated()),id:\.offset){_,tool in let id=psText(connection,"id"),name=psText(tool,"name");Toggle(name+(tool["requiresApproval"] as? Bool==true ? " · 原逐次审批":tool["readOnly"] as? Bool==true ? " · 只读":""),isOn:Binding(get:{(fields["tools"] as? [[String:String]] ?? []).contains{$0["id"]==id&&$0["tool"]==name}},set:{setTool(id,name,$0)}))}}}
            }
        }
        Section{Button("放弃此草稿，读取当前设置",role:.destructive){model.discard()};Text("保存只影响以后创建的工作；不会启用连接、修改动作审批或更新当前会话。").font(.caption)}
    }.disabled(!model.editable).navigationTitle("编辑原项目配置").toolbar{ToolbarItem(placement:.cancellationAction){Button("返回，保留草稿"){dismiss()}.disabled(model.busy)};ToolbarItem(placement:.confirmationAction){Button("保存原请求"){model.save()}.disabled(!model.editable)}}}
}
