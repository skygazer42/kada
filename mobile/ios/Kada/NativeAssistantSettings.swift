import SwiftUI
import KadaKit
import UniformTypeIdentifiers

// OpenMaus fixed settings sections adapted to current native paired assistant definitions.
// Fixed source/license: third_party/OpenMausBot/NATIVE-ASSISTANT-IOS-SOURCES.json.
typealias AssistantSettingsRecord=[String:Any]
private func assistantText(_ value:AssistantSettingsRecord,_ key:String)->String{value[key] as? String ?? ""}
private func assistantRows(_ value:AssistantSettingsRecord,_ key:String)->[AssistantSettingsRecord]{value[key] as? [AssistantSettingsRecord] ?? []}
private func assistantJSON(_ value:Any)throws->String{String(decoding:try JSONSerialization.data(withJSONObject:value,options:[.fragmentsAllowed,.sortedKeys,.withoutEscapingSlashes]),as:UTF8.self)}
private func assistantObject(_ bytes:Data)throws->AssistantSettingsRecord{guard let value=try JSONSerialization.jsonObject(with:bytes) as? AssistantSettingsRecord else{throw PortalError("原助手编辑记录不可读。")};return value}
private func assistantEncoding(_ value:AssistantSettingsRecord)throws->Data{try JSONSerialization.data(withJSONObject:value,options:[.sortedKeys,.withoutEscapingSlashes])}
private func assistantValueText(_ raw:Any?,_ fallback:String)->String{guard let raw,!(raw is NSNull) else{return fallback};return (try? assistantJSON(raw)) ?? "原设置暂不可显示"}
private let assistantSettingFields=["name","description","instructions","tools","model","memoryScope","skills","browserProfile","thinkingLevel","appearance"]

struct NativeAssistantEdit:Codable,Identifiable{
    let id:String;let projectId:String;let roleId:String?;let original:Data;var values:Data
    var kind:String{roleId==nil ? "create":"update"}
    func fields()throws->AssistantSettingsRecord{try assistantObject(values)}
    func snapshot()throws->AssistantSettingsRecord{try assistantObject(original)}
    func body()throws->AssistantSettingsRecord{
        let fields=try self.fields(),snapshot=try self.snapshot();var body:AssistantSettingsRecord=[:]
        for key in assistantSettingFields{guard let value=fields[key] else{if key=="appearance"{continue};throw PortalError("原助手草稿缺少字段。")};let before:Any;if let original=snapshot[key]{before=original}else if key=="memoryScope"{before="shared"}else if key=="description"{before=""}else{before=NSNull()};let changed=(try assistantJSON(value)) != (try assistantJSON(before));if roleId==nil||changed{body[key]=value}}
        if roleId != nil{guard let revision=snapshot["revision"] as? Int,revision>0,snapshot["id"] as? String==roleId,snapshot["archived"] as? Bool==false,snapshot["editingBlocked"] as? Bool != true else{throw PortalError("原助手修订已归档或包含本机保护资料。")};body["revision"]=revision;guard body.count>1 else{throw PortalError("没有需要保存的设置改动。")}}
        return body
    }
}

@MainActor final class NativeAssistantSettingsModel:ObservableObject{
    let source:PortalClient;let pairingId:String;var hostId:String{source.host.id}
    @Published private(set) var projects:[AssistantSettingsRecord]=[]
    @Published private(set) var selectedProject:String?
    @Published private(set) var state:AssistantSettingsRecord=[:]
    @Published private(set) var role:AssistantSettingsRecord?
    @Published private(set) var busy=false
    @Published private(set) var pending:AssistantSettingsCommand?
    @Published private(set) var journalReady=true
    @Published var problem=""
    @Published private(set) var notice=""
    @Published var editor:NativeAssistantEdit?
    var foreground=true
    private var selectedRole:String?
    private var active=true;private var client:PortalClient?;private var work:Task<Void,Never>?;private var poll:Task<Void,Never>?
    private let store=DeviceStore();private let key:String
    init(source:PortalClient,pairingId:String){self.source=source;self.pairingId=pairingId;key="assistant-settings:\(source.host.id):\(source.host.accountId):\(source.host.deviceId):\(pairingId)";do{let raw=try store.draft(key);if !raw.isEmpty{let command=try JSONDecoder().decode(AssistantSettingsCommand.self,from:Data(raw.utf8));try command.validate();pending=command}}catch{journalReady=false;problem="原助手设置待续记录不可读，保留记录并停止新写入。"}}
    var editable:Bool{active && !busy && pending==nil && journalReady}
    private func original()throws->PortalClient{guard let client else{throw PortalError("原电脑连接尚不可用。")};return client}
    func launch(_ action:@escaping @MainActor ()async throws->Void){guard active,!busy else{return};busy=true;problem=journalReady ? "":"原待续记录不可用，停止新写入。";work=Task{do{try await action()}catch is CancellationError{}catch{if active{problem=error.localizedDescription;if let status=(error as? PortalError)?.status,[401,403,404].contains(status){role=nil;state=[:];editor=nil}}};if active{busy=false}}}
    func attempt(_ action:()throws->Void){do{try action()}catch{problem=error.localizedDescription}}
    private func session()async throws->AssistantSettingsRecord{let current=try await original().session();guard current["accountId"] as? String==source.host.accountId,current["deviceId"] as? String==source.host.deviceId,current["pairingId"] as? String==pairingId,current["assistantSettings"] as? Bool==true else{throw PortalError("原电脑、配对或助手设置权限已变化。",status:401)};return current}
    func start(){guard client==nil else{return};launch{let fork=await self.source.fork();guard self.active else{await fork.close();return};self.client=fork;self.poll=Task{[weak self] in while !Task.isCancelled{do{try await Task.sleep(for:.seconds(3.5))}catch{return};guard let self,self.active else{return};if self.foreground && !self.busy && self.editor==nil{self.refresh()}}};try await self.load()}}
    private func prefix(_ id:String)throws->String{guard id.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil else{throw PortalError("原项目身份不可用。")};return "/remote/api/assistant-projects/"+id}
    func load()async throws{
        _=try await session();guard let directory=try await original().request("/remote/api/assistant-projects") as? [AssistantSettingsRecord] else{throw PortalError("原助手项目目录不可读。")};guard active else{return};projects=directory
        guard let project=selectedProject else{return};guard directory.contains(where:{$0["id"] as? String==project}) else{state=[:];role=nil;throw PortalError("原项目分享已撤回。")}
        let path=try prefix(project);guard let next=try await original().request(path+"/state") as? AssistantSettingsRecord else{throw PortalError("原项目助手设置不可读。")}
        var detail:AssistantSettingsRecord?;if let id=selectedRole{guard let value=try await original().request(path+"/roles/"+id) as? AssistantSettingsRecord else{throw PortalError("原助手资料不可读。")};detail=value}
        guard active,selectedProject==project else{return};state=next;role=detail
    }
    func refresh(){launch{try await self.load()}}
    func chooseProject(_ id:String){guard !busy else{return};selectedProject=id;selectedRole=nil;state=[:];role=nil;refresh()}
    func projectDirectory(){guard !busy else{return};selectedProject=nil;selectedRole=nil;state=[:];role=nil}
    func roleDirectory(){guard !busy else{return};selectedRole=nil;role=nil}
    func openRole(_ id:String){guard !busy else{return};guard id.range(of:"^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$",options:.regularExpression) != nil else{problem="原助手身份不可用。";return};selectedRole=id;role=nil;refresh()}
    private func draftKey(_ project:String,_ role:String?)->String{key+":editor:"+project+":"+(role ?? "new")}
    private func defaults(_ role:AssistantSettingsRecord?)->AssistantSettingsRecord{let source=role ?? [:];return ["name":source["name"] ?? "","description":source["description"] ?? "","instructions":source["instructions"] ?? "","tools":source["tools"] ?? [String](),"model":source["model"] ?? NSNull(),"memoryScope":source["memoryScope"] ?? "shared","skills":source["skills"] ?? NSNull(),"browserProfile":source["browserProfile"] ?? NSNull(),"thinkingLevel":source["thinkingLevel"] ?? NSNull(),"appearance":source["appearance"] ?? NSNull()]}
    func edit(create:Bool){attempt{
        guard editable,let project=selectedProject else{throw PortalError("先处理原待续请求。")};let originalRole=create ? nil:role
        if !create{guard let value=originalRole,value["id"] as? String==selectedRole,value["archived"] as? Bool==false,value["editingBlocked"] as? Bool != true else{throw PortalError("此原助手已归档或包含保护资料，请在原本机处理。")}}
        let id=create ? nil:selectedRole,slot=draftKey(project,id),raw=try store.draft(slot)
        if !raw.isEmpty{let saved=try JSONDecoder().decode(NativeAssistantEdit.self,from:Data(raw.utf8));guard saved.projectId==project,saved.roleId==id else{throw PortalError("原助手草稿身份不匹配，保留记录。")};_=try saved.fields();_=try saved.snapshot();editor=saved;return}
        let draft=NativeAssistantEdit(id:UUID().uuidString,projectId:project,roleId:id,original:try assistantEncoding(originalRole ?? [:]),values:try assistantEncoding(defaults(originalRole)));try saveDraft(draft);editor=draft
    }}
    private func saveDraft(_ draft:NativeAssistantEdit)throws{try store.draft(draftKey(draft.projectId,draft.roleId),text:String(decoding:JSONEncoder().encode(draft),as:UTF8.self))}
    func set(_ name:String,_ value:Any){attempt{guard editable,var draft=editor,assistantSettingFields.contains(name) else{return};var fields=try draft.fields();fields[name]=value;draft.values=try assistantEncoding(fields);try saveDraft(draft);editor=draft}}
    func editorFields()->AssistantSettingsRecord{do{return try editor?.fields() ?? [:]}catch{problem=error.localizedDescription;return [:]}}
    private func command(_ edit:NativeAssistantEdit)throws->AssistantSettingsCommand{
        guard editable,selectedProject==edit.projectId,edit.roleId==nil||selectedRole==edit.roleId else{throw PortalError("原项目或助手选择已变化，不能把草稿发到新目标。")}
        let fields=try edit.body(),cache=key+":intent:"+edit.projectId+":"+edit.kind+":"+(edit.roleId ?? "new"),request=try store.requestID(cache,text:assistantJSON(fields));var body=fields;body["requestId"]=request
        return try AssistantSettingsCommand(host:source.host,pairingId:pairingId,projectId:edit.projectId,kind:edit.kind,roleId:edit.roleId,requestId:request,body:body)
    }
    private func record(_ command:AssistantSettingsCommand)throws{guard journalReady else{throw PortalError("原设置请求日志不可用。")};try store.draft(key,text:String(decoding:JSONEncoder().encode(command),as:UTF8.self));pending=command}
    private func clear(_ command:AssistantSettingsCommand)throws{try store.draft(key+":last",text:String(decoding:JSONEncoder().encode(command),as:UTF8.self));try store.draft(key,text:"");pending=nil}
    private func receipt(_ command:AssistantSettingsCommand)async throws->AssistantSettingsRecord{guard let result=try await original().request(command.receiptPath,method:"POST",value:try command.query()) as? AssistantSettingsRecord,command.matchesReceipt(result) else{throw PortalError("原助手设置回执身份不匹配。")};return result}
    private func finish(_ command:AssistantSettingsCommand)throws{
        try store.finishRequestID(key+":intent:"+command.projectId+":"+command.kind+":"+(command.roleId ?? "new"),requestId:command.requestId)
        let slot=draftKey(command.projectId,command.roleId),raw=try store.draft(slot),fields=try command.body().filter{$0.key != "requestId"},fingerprint=try assistantJSON(fields)
        if !raw.isEmpty{let saved=try JSONDecoder().decode(NativeAssistantEdit.self,from:Data(raw.utf8));if saved.projectId==command.projectId,saved.roleId==command.roleId,try assistantJSON(saved.body())==fingerprint{try store.draft(slot,text:"")}}
        if let edit=editor,edit.projectId==command.projectId,edit.roleId==command.roleId,try assistantJSON(edit.body())==fingerprint{editor=nil}
        try clear(command);notice="原助手设置请求已记录；当前会话和执行中的角色不变。"
    }
    func saveEditor(){attempt{guard let edit=editor else{return};submit(try command(edit))}}
    func submit(_ command:AssistantSettingsCommand){launch{
        if let pending=self.pending{guard pending==command else{throw PortalError("先处理原设置请求，不能替换目标和字段。")}}
        guard command.belongs(host:self.source.host,session:try await self.session()) else{throw PortalError("原配对身份已变化。")};try Task.checkCancellation();try self.record(command);try Task.checkCancellation()
        do{let value=try await self.original().request(try command.path(),method:command.method,value:try command.body());guard try command.accepts(value) else{throw PortalError("原设置响应不匹配，结果待确认。")}}
        catch let error as PortalError{if let status=error.status,(400..<500).contains(status),![408,429].contains(status){let value=try await self.receipt(command);try Task.checkCancellation();guard self.active else{return};if value["result"] is NSNull{try self.clear(command);throw error};guard try command.acceptsReceipt(value) else{throw PortalError("原设置回执不匹配，保留请求。")}}else{throw error}}
        guard self.active else{return};try self.finish(command);try await self.load()
    }}
    func readReceipt(){guard let command=pending else{return};launch{guard command.belongs(host:self.source.host,session:try await self.session()) else{throw PortalError("只能查询原设置配对。")};let result=try await self.receipt(command);guard self.active else{return};if try command.acceptsReceipt(result){try self.finish(command);try await self.load()}else if result["result"] is NSNull{self.notice="尚无匹配的原设置记录，保留同一请求供明确续办。"}else{throw PortalError("原设置回执未匹配，保留请求。")}}}
    func stopWaiting(){guard !busy,let command=pending else{return};attempt{try clear(command);notice="仅结束本机等待，原宿主设置记录和未发送草稿保留。"}}
    func stop(){active=false;work?.cancel();poll?.cancel();let original=client;client=nil;Task{await original?.close()}}
}

struct NativeAssistantSettingsView:View{
    @ObservedObject var model:NativeAssistantSettingsModel
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
    var body:some View{NavigationStack{VStack(spacing:8){
        if !model.problem.isEmpty{Text(model.problem).foregroundStyle(.red).padding(.horizontal)};if !model.notice.isEmpty{Text(model.notice).font(.caption).padding(.horizontal)}
        List{
            if let pending=model.pending{Section("原设置结果待确认"){Text(pending.kind=="create" ? "创建原项目助手":"更新原助手设置");Text(pending.requestId).font(.caption).textSelection(.enabled);Button("读取原设置记录"){model.readReceipt()};Button("续办相同原请求"){model.submit(pending)};Button("仅结束本机等待"){model.stopWaiting()}}.disabled(model.busy)}
            if model.selectedProject==nil{Section("已授权项目"){ForEach(Array(model.projects.enumerated()),id:\.offset){_,project in Button(assistantText(project,"project")){model.chooseProject(assistantText(project,"id"))}.disabled(model.busy)};if model.projects.isEmpty{Text(model.busy ? "正在读取原项目…":"当前配对没有已共享的助手设置项目。")}}}
            else if let role=model.role{
                Section{Button("返回此项目助手"){model.roleDirectory()}.disabled(model.busy);Text(assistantText(role,"name")).font(.headline);Text("原修订 \(role["revision"] as? Int ?? 0)");if role["archived"] as? Bool==true{Text("已归档；此入口只读。")}else if role["editingBlocked"] as? Bool==true{Text("此配置包含本机保护资料，请在原电脑编辑。")}else{Button("编辑当前原修订"){model.edit(create:false)}.disabled(!model.editable)}}
                Section("原说明与完整指令"){Text(assistantText(role,"description")).textSelection(.enabled);Text(assistantText(role,"instructions")).textSelection(.enabled)}
                Section("原执行范围"){Text("模型："+assistantValueText(role["model"],"项目默认"));Text("推理级别："+(role["thinkingLevel"] as? String ?? "Pi 默认"));Text("工具："+((role["tools"] as? [String] ?? []).joined(separator:", ")));Text("记忆："+(role["memoryScope"] as? String=="isolated" ? "此助手私有":"共享项目"));Text("浏览器："+(role["browserProfile"] as? String ?? "项目默认"));Text("Skills："+assistantValueText(role["skills"],"项目默认"))}
                if let appearance=role["appearance"] as? AssistantSettingsRecord{Section("当前外观"){NativeAssistantReadOnlyAppearance(appearance:appearance,name:assistantText(role,"name"))}}
            }else{
                Section{Button("项目目录"){model.projectDirectory()}.disabled(model.busy);Text(assistantText(model.state,"project")).font(.caption).textSelection(.enabled);Button("新建此项目助手"){model.edit(create:true)}.disabled(!model.editable||model.state.isEmpty)}
                Section("项目助手"){ForEach(Array(assistantRows(model.state,"roles").enumerated()),id:\.offset){_,role in Button{model.openRole(assistantText(role,"id"))}label:{VStack(alignment:.leading){Text(assistantText(role,"name"));Text("修订 \(role["revision"] as? Int ?? 0)"+(role["archived"] as? Bool==true ? " · 已归档":"")).font(.caption)}}.disabled(model.busy)};if assistantRows(model.state,"roles").isEmpty{Text(model.busy ? "正在读取原助手…":"此原项目暂无保存的助手。")}}
            }
        }
        if model.busy{ProgressView().accessibilityLabel("正在处理原助手设置")}
    }.navigationTitle("助手设置").toolbar{ToolbarItem(placement:.cancellationAction){Button("原电脑"){dismiss()}};ToolbarItem(placement:.primaryAction){Button("刷新"){model.refresh()}.disabled(model.busy)}}
        .onAppear{model.foreground=phase == .active;model.start()}.onChange(of:phase){_,value in model.foreground=value == .active}
        .sheet(item:$model.editor){_ in NativeAssistantEditor(model:model)}
    }}
}

private struct NativeAssistantEditor:View{
    @ObservedObject var model:NativeAssistantSettingsModel
    @Environment(\.dismiss) private var dismiss
    @State private var toolsText=""
    @State private var choosingAvatar=false
    @State private var avatarDraftId:String?
    private var fields:AssistantSettingsRecord{model.editorFields()}
    private func text(_ name:String)->Binding<String>{Binding(get:{assistantText(fields,name)},set:{model.set(name,$0)})}
    private func json(_ value:Any?)->String{(try? assistantJSON(value ?? NSNull())) ?? "null"}
    private func modelKey(_ value:AssistantSettingsRecord)->String{json(["provider":assistantText(value,"provider"),"modelId":assistantText(value,"modelId")])}
    private var modelChoices:[(String,String)]{
        var choices=[("null","使用项目默认模型")]+assistantRows(model.state,"models").map{(modelKey($0),assistantText($0,"name")+" · "+assistantText($0,"provider"))}
        let original=json(fields["model"]);if !choices.contains(where:{$0.0==original}){choices.append((original,"当前原模型（目录暂不可用）"))};return choices
    }
    private var thinkingChoices:[String]{
        let selected=fields["model"] as? AssistantSettingsRecord ?? model.state["defaultModel"] as? AssistantSettingsRecord ?? [:]
        let entry=assistantRows(model.state,"models").first{assistantText($0,"provider")==assistantText(selected,"provider")&&assistantText($0,"modelId")==assistantText(selected,"modelId")}
        var choices=[""]+(entry?["thinkingLevels"] as? [String] ?? []);let current=assistantText(fields,"thinkingLevel");if !choices.contains(current){choices.append(current)};return choices
    }
    private var browserChoices:[(String,String)]{var choices=[("","使用项目默认浏览器")]+assistantRows(model.state,"browserProfiles").map{(assistantText($0,"name"),assistantText($0,"name")+($0["connected"] as? Bool==true ? "":"（未连接）"))};let current=assistantText(fields,"browserProfile");if !choices.contains(where:{$0.0==current}){choices.append((current,current+"（当前不可用）"))};return choices}
    private var skillChoices:[(String,String)]{
        var choices=assistantRows(model.state,"skills").flatMap{skill in (skill["versions"] as? [String] ?? []).map{version in let key=assistantText(skill,"name")+"@"+version;return (key,key+(skill["enabled"] as? Bool==true&&(skill["issue"]==nil||skill["issue"] is NSNull) ? "":"（当前不可用）"))}}
        for skill in fields["skills"] as? [[String:String]] ?? []{let key=(skill["name"] ?? "")+"@"+(skill["version"] ?? "");if !choices.contains(where:{$0.0==key}){choices.append((key,key+"（当前不可用）"))}};return choices
    }
    private func chooseSkill(_ key:String,_ selected:Bool){var skills=fields["skills"] as? [[String:String]] ?? [];let parts=key.split(separator:"@",maxSplits:1).map(String.init);guard parts.count==2 else{return};if selected{skills.removeAll{$0["name"]==parts[0]};skills.append(["name":parts[0],"version":parts[1]])}else{skills.removeAll{$0["name"]==parts[0]&&$0["version"]==parts[1]}};model.set("skills",skills.sorted{($0["name"] ?? "")<($1["name"] ?? "")})}
    private var appearance:AssistantSettingsRecord{if let value=fields["appearance"]{return value as? AssistantSettingsRecord ?? [:]};guard let draft=model.editor,let source=try? draft.snapshot() else{return [:]};return source["appearance"] as? AssistantSettingsRecord ?? [:]}
    private func setAppearance(_ name:String,_ value:Any){var look=appearance;if look["color"]==nil{look["color"]="green"};look[name]=value;model.set("appearance",look)}
    private func appearanceText(_ name:String)->Binding<String>{Binding(get:{assistantText(appearance,name)},set:{setAppearance(name,$0)})}
    private func importAvatar(_ result:Result<URL,Error>){model.attempt{
        defer{avatarDraftId=nil};let url=try result.get(),access=url.startAccessingSecurityScopedResource();defer{if access{url.stopAccessingSecurityScopedResource()}}
        let handle=try FileHandle(forReadingFrom:url);defer{try? handle.close()};let bytes=try handle.read(upToCount:65537) ?? Data(),avatar=try AssistantAppearance.avatar(bytes:bytes,crop:(appearance["avatar"] as? AssistantSettingsRecord)?["crop"] as? String ?? "circle")
        guard model.editable,let editId=avatarDraftId,model.editor?.id==editId else{throw PortalError("原助手草稿已改变，请重新选择图片。")};setAppearance("avatar",avatar)
    }}
    var body:some View{NavigationStack{Form{
        if !model.problem.isEmpty{Text(model.problem).foregroundStyle(.red)}
        if let draft=model.editor{Section{Text(draft.kind=="create" ? "新建当前项目助手":"编辑原助手修订；保存冲突会保留输入。");Text(draft.projectId).font(.caption).textSelection(.enabled)}}
        Section("身份与完整指令"){TextField("助手名称",text:text("name"));TextField("说明",text:text("description"),axis:.vertical).lineLimit(2...5);TextEditor(text:text("instructions")).frame(minHeight:220).accessibilityLabel("完整原助手指令")}.disabled(!model.editable)
        Section("模型与思考"){
            Picker("模型",selection:Binding(get:{json(fields["model"])},set:{value in model.attempt{let chosen=try JSONSerialization.jsonObject(with:Data(value.utf8),options:[.fragmentsAllowed]);model.set("model",chosen)}})){ForEach(modelChoices,id:\.0){key,label in Text(label).tag(key)}}
            Picker("推理级别",selection:Binding(get:{assistantText(fields,"thinkingLevel")},set:{model.set("thinkingLevel",$0.isEmpty ? NSNull():$0 as Any)})){ForEach(thinkingChoices,id:\.self){value in Text(value.isEmpty ? "使用 Pi 默认":value).tag(value)}}
            Text("模型与思考只影响后续选用此助手的工作；不切换当前聊天或增加预算。").font(.caption)
        }.disabled(!model.editable)
        Section("原工具与项目范围"){
            TextEditor(text:$toolsText).frame(minHeight:120).accessibilityLabel("允许工具，每行一个准确名称").onChange(of:toolsText){_,value in model.set("tools",value.components(separatedBy:.newlines).map{$0.trimmingCharacters(in:.whitespacesAndNewlines)}.filter{!$0.isEmpty})}
            Text("每行一个原工具名称，无通配符；保存设置不代替后续逐次动作审批。").font(.caption)
            Picker("记忆范围",selection:text("memoryScope")){Text("共享项目记忆").tag("shared");Text("此助手私有记忆").tag("isolated")}
            Picker("默认浏览器",selection:Binding(get:{assistantText(fields,"browserProfile")},set:{model.set("browserProfile",$0.isEmpty ? NSNull():$0 as Any)})){ForEach(browserChoices,id:\.0){key,label in Text(label).tag(key)}}
        }.disabled(!model.editable)
        Section("Skills"){
            Picker("选择方式",selection:Binding(get:{fields["skills"] is NSNull ? "project":"assigned"},set:{model.set("skills",$0=="project" ? NSNull():[[String:String]]() as Any)})){Text("使用项目默认").tag("project");Text("选择固定版本").tag("assigned")}
            if !(fields["skills"] is NSNull){ForEach(skillChoices,id:\.0){key,label in Toggle(label,isOn:Binding(get:{(fields["skills"] as? [[String:String]] ?? []).contains{($0["name"] ?? "")+"@"+($0["version"] ?? "")==key}},set:{chooseSkill(key,$0)}))};Text("未选任何项表示不分配 Skills；固定版本不可用时保留显示，不静默替换。").font(.caption)}
        }.disabled(!model.editable)
        Section("助手外观"){
            if !appearance.isEmpty{NativeAssistantReadOnlyAppearance(appearance:appearance,name:assistantText(fields,"name"))}
            Picker("颜色",selection:Binding(get:{assistantText(appearance,"color")},set:{color in if color.isEmpty{model.set("appearance",NSNull())}else{setAppearance("color",color)}})){Text("默认外观").tag("");ForEach(AssistantAppearance.colors,id:\.self){Text($0).tag($0)}}
            if !appearance.isEmpty{TextField("形象表情说明",text:appearanceText("mascotExpression"));TextField("形象身体说明",text:appearanceText("mascotBody"))}
            Button("选择本地头像"){avatarDraftId=model.editor?.id;choosingAvatar=true}
            if let avatar=appearance["avatar"] as? AssistantSettingsRecord{
                Picker("头像裁剪",selection:Binding(get:{assistantText(avatar,"crop")},set:{crop in var value=avatar;value["crop"]=crop;setAppearance("avatar",value)})){Text("圆形").tag("circle");Text("圆角").tag("rounded");Text("方形").tag("square")}
                Button("移除头像",role:.destructive){var look=appearance;look.removeValue(forKey:"avatar");model.set("appearance",look)}
            }
            if !appearance.isEmpty{Button("恢复默认外观",role:.destructive){model.set("appearance",NSNull())}}
            Text("本地 PNG、JPEG 或 WebP，最多 64 KiB；与本次助手设置一起保存。").font(.caption)
        }.disabled(!model.editable)
        Text("归档及本机保护设置请在原电脑处理。").font(.caption)
    }.navigationTitle("编辑原助手设置").toolbar{ToolbarItem(placement:.cancellationAction){Button("返回，保留草稿"){dismiss()}.disabled(model.busy)};ToolbarItem(placement:.confirmationAction){Button("保存原请求"){model.saveEditor()}.disabled(!model.editable)}}.onAppear{toolsText=(fields["tools"] as? [String] ?? []).joined(separator:"\n")}.fileImporter(isPresented:$choosingAvatar,allowedContentTypes:[.png,.jpeg,UTType(filenameExtension:"webp") ?? .image]){importAvatar($0)}}
}

private struct NativeAssistantReadOnlyAppearance:View{
    let appearance:AssistantSettingsRecord;let name:String
    var body:some View{let key="original-assistant",row:AssistantSettingsRecord=["key":key,"name":name,"appearance":["color":appearance["color"] ?? "","hasAvatar":appearance["avatar"] != nil]];let package:AssistantSettingsRecord=["agents":[["key":key,"appearance":appearance]]];NativeTemplateAppearance(template:["canRequestInstall":true,"agents":[row],"document":["package":package]],kind:"agents",key:key,name:name)}
}
