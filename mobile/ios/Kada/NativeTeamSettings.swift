import SwiftUI
import CryptoKit
import KadaKit

// Rakazo GroupPanel forms/member selection on existing Kada native project/team operations.
// Fixed implementation/license: third_party/Rakazo/NATIVE-TEAM-IOS-SOURCES.json.
private func teamEncoding<T:Encodable>(_ value:T)throws->Data{let encoder=JSONEncoder();encoder.outputFormatting=[.sortedKeys,.withoutEscapingSlashes];return try encoder.encode(value)}
private func teamDecode<T:Decodable>(_ type:T.Type,_ value:Any)throws->T{try JSONDecoder().decode(type,from:JSONSerialization.data(withJSONObject:value,options:[.sortedKeys,.withoutEscapingSlashes]))}
private func teamJSON(_ value:[String:Any])throws->String{String(decoding:try JSONSerialization.data(withJSONObject:value,options:[.sortedKeys,.withoutEscapingSlashes]),as:UTF8.self)}
private func teamHash(_ value:String)->String{SHA256.hash(data:Data(value.utf8)).map{String(format:"%02x",$0)}.joined()}
private func teamProjectId(_ value:String)->Bool{value.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil}

struct NativeTeamProject:Codable,Identifiable{let id:String;let project:String}
struct NativeTeamRole:Codable,Identifiable{let id:String;let name:String;let revision:Int;let archived:Bool}
struct NativeTeamMember:Codable,Identifiable{let id:String;let name:String;let revision:Int;var ref:TeamSettingsMember{TeamSettingsMember(id:id,revision:revision)}}
struct NativeTeamSummary:Codable,Identifiable{let id:String;let title:String;let revision:Int;let control:String;let editable:Bool;let members:[NativeTeamMember]}
private struct NativeTeamState:Decodable{
    let projectId:String;let teams:[NativeTeamSummary];let roles:[NativeTeamRole];let minMembers:Int;let maxMembers:Int
    func validate(_ project:String)throws{
        guard projectId==project,minMembers==2,maxMembers==8,Set(teams.map(\.id)).count==teams.count,Set(roles.map(\.id)).count==roles.count,roles.allSatisfy({TeamSettingsCommand.uuid($0.id)&&$0.revision>0&&$0.name.utf16.count<=80}),teams.allSatisfy({TeamSettingsCommand.uuid($0.id)&&$0.revision>0&&$0.title.utf16.count<=80&&(2...8).contains($0.members.count)&&Set($0.members.map(\.id)).count==$0.members.count&&$0.members.allSatisfy({TeamSettingsCommand.uuid($0.id)&&$0.revision>0})}) else{throw PortalError("原团队目录的身份或修订不可用。")}
    }
}
struct NativeTeamEdit:Codable,Identifiable{
    let id:String;let projectId:String;let team:NativeTeamSummary?;let roles:[NativeTeamRole]
    var title:String;var members:[TeamSettingsMember]
    var kind:String{team==nil ? "create":"update"}
    var teamId:String?{team?.id}
    func validate()throws{
        guard teamProjectId(projectId),members.count<=8,Set(members.map(\.id)).count==members.count,members.allSatisfy({TeamSettingsCommand.uuid($0.id)&&$0.revision>0}),Set(roles.map(\.id)).count==roles.count,roles.allSatisfy({TeamSettingsCommand.uuid($0.id)&&$0.revision>0}) else{throw PortalError("原团队草稿身份不可用，保留原记录。")}
        if let team{guard TeamSettingsCommand.uuid(team.id),team.revision>0,team.editable else{throw PortalError("此原团队不能在手机修改。")}}
    }
    func fields()throws->[String:Any]{
        try validate();let title=title.trimmingCharacters(in:.whitespacesAndNewlines)
        var value:[String:Any]=["title":title,"members":members.map{["id":$0.id,"revision":$0.revision]}];if let team{value["revision"]=team.revision};return value
    }
    func name(_ ref:TeamSettingsMember)->String{roles.first{$0.id==ref.id&&$0.revision==ref.revision}?.name ?? team?.members.first{$0.id==ref.id&&$0.revision==ref.revision}?.name ?? ref.id}
}

@MainActor final class NativeTeamSettingsModel:ObservableObject{
    let source:PortalClient;let pairingId:String;var hostId:String{source.host.id}
    @Published private(set) var projects:[NativeTeamProject]=[]
    @Published private(set) var selectedProject:String?
    @Published private(set) var teams:[NativeTeamSummary]=[]
    @Published private(set) var roles:[NativeTeamRole]=[]
    @Published private(set) var selectedTeam:String?
    @Published private(set) var loaded=false
    @Published private(set) var busy=false
    @Published private(set) var pending:TeamSettingsCommand?
    @Published private(set) var journalReady=true
    @Published var editor:NativeTeamEdit?
    @Published var problem=""
    @Published private(set) var notice=""
    var foreground=true
    private let store=DeviceStore();private let key:String
    private var active=true;private var client:PortalClient?;private var work:Task<Void,Never>?;private var poll:Task<Void,Never>?
    init(source:PortalClient,pairingId:String){
        self.source=source;self.pairingId=pairingId;key="team-settings:\(source.host.id):\(source.host.accountId):\(source.host.deviceId):\(pairingId)"
        do{let raw=try store.draft(key);if !raw.isEmpty{let command=try JSONDecoder().decode(TeamSettingsCommand.self,from:Data(raw.utf8));try command.validate();pending=command}}catch{journalReady=false;problem="原团队待续记录不可读，保留记录并停止新写入。"}
    }
    var editable:Bool{active && !busy && pending==nil && journalReady && loaded}
    var team:NativeTeamSummary?{teams.first{$0.id==selectedTeam}}
    var projectLabel:String{projects.first{$0.id==selectedProject}?.project ?? ""}
    private func original()throws->PortalClient{guard let client else{throw PortalError("原电脑连接尚不可用。")};return client}
    func attempt(_ action:()throws->Void){do{try action()}catch{problem=error.localizedDescription}}
    private func launch(_ action:@escaping @MainActor ()async throws->Void){
        guard active,!busy else{return};busy=true;problem=journalReady ? "":"原待续记录不可读，停止新写入。"
        work=Task{do{try await action()}catch is CancellationError{}catch{if active{problem=error.localizedDescription;if let status=(error as? PortalError)?.status,[401,403,404].contains(status){teams=[];roles=[];loaded=false;editor=nil}}};if active{busy=false}}
    }
    private func session()async throws->[String:Any]{let current=try await original().session();guard current["accountId"] as? String==source.host.accountId,current["deviceId"] as? String==source.host.deviceId,current["pairingId"] as? String==pairingId,current["teamSettings"] as? Bool==true else{throw PortalError("原电脑、配对或团队设置授权已变化。",status:401)};return current}
    private func prefix(_ id:String)throws->String{guard teamProjectId(id) else{throw PortalError("原团队项目身份不可用。")};return "/remote/api/team-projects/"+id}
    func start(){guard client==nil else{return};launch{let fork=await self.source.fork();guard self.active else{await fork.close();return};self.client=fork;self.poll=Task{[weak self] in while !Task.isCancelled{do{try await Task.sleep(for:.seconds(3.5))}catch{return};guard let self,self.active else{return};if self.foreground && !self.busy && self.editor==nil{self.refresh()}}};try await self.load()}}
    private func load()async throws{
        _=try await session();let rawDirectory=try await original().request("/remote/api/team-projects"),directory=try teamDecode([NativeTeamProject].self,rawDirectory)
        guard Set(directory.map(\.id)).count==directory.count,directory.allSatisfy({teamProjectId($0.id) && !$0.project.isEmpty}) else{throw PortalError("原团队项目目录不可读。")}
        try Task.checkCancellation();guard active else{return};projects=directory
        guard let project=selectedProject else{return};guard directory.contains(where:{$0.id==project}) else{teams=[];roles=[];loaded=false;throw PortalError("原团队项目授权已撤回。",status:403)}
        let rawState=try await original().request(try prefix(project)+"/state"),next=try teamDecode(NativeTeamState.self,rawState);try next.validate(project);try Task.checkCancellation();guard active,selectedProject==project else{return};teams=next.teams;roles=next.roles;loaded=true
    }
    func refresh(){guard editor==nil else{return};launch{try await self.load()}}
    func chooseProject(_ id:String){guard !busy,editor==nil,teamProjectId(id) else{return};selectedProject=id;selectedTeam=nil;teams=[];roles=[];loaded=false;refresh()}
    func projectDirectory(){guard !busy,editor==nil else{return};selectedProject=nil;selectedTeam=nil;teams=[];roles=[];loaded=false}
    func openTeam(_ id:String){guard !busy,editor==nil,TeamSettingsCommand.uuid(id) else{return};selectedTeam=id}
    func teamDirectory(){guard !busy,editor==nil else{return};selectedTeam=nil}
    private func draftSlot(_ project:String,_ team:String?)->String{key+":editor:"+project+":"+(team ?? "new")}
    private func saveDraft(_ draft:NativeTeamEdit)throws{try store.draft(draftSlot(draft.projectId,draft.teamId),text:String(decoding:teamEncoding(draft),as:UTF8.self))}
    func edit(create:Bool){attempt{
        guard editable,let project=selectedProject else{throw PortalError("先读取当前原项目并处理待续请求。")};let snapshot=create ? nil:team
        if !create{guard let snapshot,snapshot.id==selectedTeam,snapshot.editable else{throw PortalError("此团队含跨项目成员或当前不允许编辑，请在原电脑处理。")}}
        let teamId=snapshot?.id,raw=try store.draft(draftSlot(project,teamId))
        if !raw.isEmpty{let saved=try JSONDecoder().decode(NativeTeamEdit.self,from:Data(raw.utf8));try saved.validate();guard saved.projectId==project,saved.teamId==teamId else{throw PortalError("原团队草稿目标不符，保留记录。")};editor=saved;return}
        let draft=NativeTeamEdit(id:UUID().uuidString,projectId:project,team:snapshot,roles:roles,title:snapshot?.title ?? "",members:snapshot?.members.map(\.ref) ?? []);try saveDraft(draft);editor=draft
    }}
    private func change(_ action:(inout NativeTeamEdit)->Void){attempt{guard editable,var draft=editor else{return};action(&draft);try draft.validate();try saveDraft(draft);editor=draft}}
    func title(_ value:String){change{$0.title=value}}
    func remove(_ id:String){change{$0.members.removeAll{$0.id==id}}}
    func select(_ role:NativeTeamRole){change{draft in guard !role.archived,draft.members.count<8,!draft.members.contains(where:{$0.id==role.id}) else{return};draft.members.append(TeamSettingsMember(id:role.id,revision:role.revision))}}
    private func intentSlot(_ project:String,_ kind:String,_ team:String?,_ fields:[String:Any])throws->String{key+":intent:"+project+":"+kind+":"+(team ?? "new")+":"+teamHash(try teamJSON(fields))}
    private func command(_ edit:NativeTeamEdit)throws->TeamSettingsCommand{
        guard editable,selectedProject==edit.projectId,edit.teamId==nil||selectedTeam==edit.teamId else{throw PortalError("原团队选择已变化，不能把草稿提交给另一目标。")}
        if let team=edit.team,edit.title.trimmingCharacters(in:.whitespacesAndNewlines)==team.title,edit.members==team.members.map(\.ref){throw PortalError("没有需要保存的团队改动。")}
        let fields=try edit.fields(),slot=try intentSlot(edit.projectId,edit.kind,edit.teamId,fields),request=try store.requestID(slot,text:teamJSON(fields));var body=fields;body["requestId"]=request
        return try TeamSettingsCommand(host:source.host,pairingId:pairingId,projectId:edit.projectId,kind:edit.kind,teamId:edit.teamId,requestId:request,body:body)
    }
    private func record(_ command:TeamSettingsCommand)throws{guard journalReady else{throw PortalError("原团队请求日志不可用。")};try store.draft(key,text:String(decoding:teamEncoding(command),as:UTF8.self));pending=command}
    private func clear(_ command:TeamSettingsCommand)throws{try store.draft(key+":last",text:String(decoding:teamEncoding(command),as:UTF8.self));try store.draft(key,text:"");pending=nil}
    private func receipt(_ command:TeamSettingsCommand)async throws->[String:Any]{guard let value=try await original().request(command.receiptPath,method:"POST",value:try command.query()) as? [String:Any],command.matchesReceipt(value) else{throw PortalError("原团队回执身份不匹配，保留原命令。")};return value}
    private func finish(_ command:TeamSettingsCommand)throws{
        let fields=try command.body().filter{$0.key != "requestId"},fingerprint=try teamJSON(fields),slot=draftSlot(command.projectId,command.teamId)
        try store.finishRequestID(intentSlot(command.projectId,command.kind,command.teamId,fields),requestId:command.requestId)
        let raw=try store.draft(slot);if !raw.isEmpty{let saved=try JSONDecoder().decode(NativeTeamEdit.self,from:Data(raw.utf8));if saved.projectId==command.projectId,saved.teamId==command.teamId,try teamJSON(saved.fields())==fingerprint{try store.draft(slot,text:"")}}
        if let draft=editor,draft.projectId==command.projectId,draft.teamId==command.teamId,try teamJSON(draft.fields())==fingerprint{editor=nil}
        try clear(command);notice="原团队设置已记录；没有派工、分享聊天或增加执行权限。"
    }
    func saveEditor(){attempt{guard let editor else{return};submit(try command(editor))}}
    func submit(_ command:TeamSettingsCommand){launch{
        if let pending=self.pending{guard pending==command else{throw PortalError("先处理原团队请求，不能替换目标或字段。")}}
        guard command.belongs(host:self.source.host,session:try await self.session()) else{throw PortalError("原团队配对身份已变化。")};try Task.checkCancellation();try self.record(command);try Task.checkCancellation()
        do{let response=try await self.original().request(try command.path(),method:command.method,value:try command.body());guard try command.accepts(response) else{throw PortalError("原团队响应不匹配，结果待确认。")}}
        catch let error as PortalError{if let status=error.status,(400..<500).contains(status),![408,429].contains(status){let response=try await self.receipt(command);try Task.checkCancellation();guard self.active else{return};if response["result"] is NSNull{try self.clear(command);throw error};guard try command.acceptsReceipt(response) else{throw PortalError("原团队回执未匹配，保留请求。")}}else{throw error}}
        guard self.active else{return};try self.finish(command);try await self.load()
    }}
    func readReceipt(){guard let command=pending else{return};launch{guard command.belongs(host:self.source.host,session:try await self.session()) else{throw PortalError("只能查询原团队配对的请求。")};let response=try await self.receipt(command);guard self.active else{return};if try command.acceptsReceipt(response){try self.finish(command);try await self.load()}else if response["result"] is NSNull{self.notice="尚无原记录，保留同一编号供明确续办。"}else{throw PortalError("原团队结果未匹配，保留请求。")}}}
    func stopWaiting(){guard !busy,let command=pending else{return};attempt{try clear(command);notice="仅结束本机等待，原编号、草稿和宿主记录保留；没有取消原修改。"}}
    func stop(){active=false;work?.cancel();poll?.cancel();let original=client;client=nil;Task{await original?.close()}}
}

struct NativeTeamSettingsView:View{
    @ObservedObject var model:NativeTeamSettingsModel
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
    var body:some View{NavigationStack{VStack(spacing:8){
        if !model.problem.isEmpty{Text(model.problem).foregroundStyle(.red).padding(.horizontal)}
        if !model.notice.isEmpty{Text(model.notice).font(.caption).padding(.horizontal)}
        List{
            if let pending=model.pending{Section("原团队结果待确认"){Text(pending.kind=="create" ? "创建原项目团队":"更新原团队定义");Text(pending.requestId).font(.caption).textSelection(.enabled);Button("读取原团队记录"){model.readReceipt()};Button("续办相同原请求"){model.submit(pending)};Button("仅结束本机等待"){model.stopWaiting()}}.disabled(model.busy)}
            if model.selectedProject==nil{Section("已授权的团队设置项目"){ForEach(model.projects){project in Button(project.project){model.chooseProject(project.id)}.disabled(model.busy)};if model.projects.isEmpty{Text(model.busy ? "正在读取原项目…":"此配对没有团队设置授权。")}}}
            else if let team=model.team{
                Section{Button("返回此项目团队"){model.teamDirectory()}.disabled(model.busy);Text(team.title).font(.headline);Text("原修订 \(team.revision) · \(team.control)");if team.editable{Button("编辑当前原修订"){model.edit(create:false)}.disabled(!model.editable)}else{Text("此原团队含跨项目成员或不满足当前编辑范围，请在原电脑管理。")}}
                Section("当前固定成员"){ForEach(team.members){member in VStack(alignment:.leading){Text(member.name);Text("修订 \(member.revision)").font(.caption)}}}
            }else{
                Section{Button("项目目录"){model.projectDirectory()}.disabled(model.busy);Text(model.projectLabel).font(.caption).textSelection(.enabled);Button("创建此项目团队"){model.edit(create:true)}.disabled(!model.editable);Text("只管理团队名称与成员。聊天、文件、派工与流程授权仍分别管理。").font(.caption)}
                Section("项目团队"){ForEach(model.teams){team in Button{model.openTeam(team.id)}label:{VStack(alignment:.leading){Text(team.title);Text("修订 \(team.revision) · \(team.members.count) 位成员"+(team.editable ? "":" · 此入口只读")).font(.caption)}}.disabled(model.busy)};if model.teams.isEmpty{Text(model.busy ? "正在读取原团队…":"此原项目暂无团队。")}}
            }
        }
        if model.busy{ProgressView().accessibilityLabel("正在处理原团队设置")}
    }.navigationTitle("团队设置").toolbar{ToolbarItem(placement:.cancellationAction){Button("原电脑"){dismiss()}};ToolbarItem(placement:.primaryAction){Button("刷新"){model.refresh()}.disabled(model.busy||model.editor != nil)}}
        .onAppear{model.foreground=phase == .active;model.start()}.onChange(of:phase){_,value in model.foreground=value == .active}
        .sheet(item:$model.editor){_ in NativeTeamEditor(model:model)}
    }}
}

private struct NativeTeamEditor:View{
    @ObservedObject var model:NativeTeamSettingsModel
    @Environment(\.dismiss) private var dismiss
    @State private var choosingMembers=false
    var body:some View{NavigationStack{Form{
        if !model.problem.isEmpty{Text(model.problem).foregroundStyle(.red)}
        if let draft=model.editor{
            Section("团队名称"){TextField("名称",text:Binding(get:{model.editor?.title ?? ""},set:{model.title($0)}));if let team=draft.team{Text("原团队修订 \(team.revision)；名单更新不会自动采用到此草稿。").font(.caption)}}
            Section("已选成员（\(draft.members.count)/8）"){
                ForEach(draft.members){ref in HStack{VStack(alignment:.leading){Text(draft.name(ref));Text("固定修订 \(ref.revision)").font(.caption)};Spacer();Button("移除",role:.destructive){model.remove(ref.id)}}
                if draft.members.isEmpty{Text("选择 2–8 位当前项目助手。")}
                Button(choosingMembers ? "收起候选":"选择项目助手"){choosingMembers.toggle()}
            }
            if choosingMembers{Section("打开编辑时的原助手版本"){
                ForEach(draft.roles){role in
                    let selected=draft.members.first{$0.id==role.id}
                    Button{if selected==nil{model.select(role)}}label:{HStack{VStack(alignment:.leading){Text(role.name);Text("目录修订 \(role.revision)"+(role.archived ? " · 已归档":"")).font(.caption)};Spacer();if let selected{Text(selected.revision==role.revision ? "已选":"已选旧修订 \(selected.revision)").font(.caption)}}}.disabled(role.archived||selected != nil||draft.members.count>=8)
                }
                Text("选中旧版本时先移除，再明确选择此处的版本；不会自动切换。目录变化或冲突需回原电脑核对，现有草稿保留。").font(.caption)
            }}
            Section{Text("修改期间有运行或排队工作，宿主会拒绝改变定义，不中断既有派工。保存不会自动分享新团队或批准工具动作。").font(.caption)}
        }
    }.disabled(!model.editable).navigationTitle("编辑原团队").toolbar{ToolbarItem(placement:.cancellationAction){Button("返回，保留草稿"){dismiss()}.disabled(model.busy)};ToolbarItem(placement:.confirmationAction){Button("保存原请求"){model.saveEditor()}.disabled(!model.editable)}}}
}
