import SwiftUI
import KadaKit

// Native SwiftUI adaptation of fixed Rakazo organization/Space settings and Codync's original paired client.
// Source/Apache-2.0 notices: third_party/Rakazo/ORGANIZATION-SOURCES.json; third_party/Codync/MOBILE-SOURCES.json.
typealias NativeOrgRecord = [String: Any]
private func text(_ object: NativeOrgRecord, _ field: String) -> String { object[field] as? String ?? "" }
private func yes(_ object: NativeOrgRecord, _ field: String) -> Bool { object[field] as? Bool == true }
private func rows(_ object: NativeOrgRecord, _ field: String) -> [NativeOrgRecord] { object[field] as? [NativeOrgRecord] ?? [] }
private func strings(_ object: NativeOrgRecord, _ field: String) -> [String] { object[field] as? [String] ?? [] }
private func number(_ object: NativeOrgRecord, _ field: String) throws -> Int { guard let value = object[field] as? Int, value > 0 else { throw PortalError("原修订不可用，请刷新后重试。") }; return value }
private func orgPath(_ id: String) throws -> String { guard id.range(of: "^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$", options: .regularExpression) != nil else { throw PortalError("原组织身份不可用。") }; return "/remote/api/organizations/" + id }
private let nativeOrgScopeNames=["shared-threads":"会话","shared-rooms":"团队","shared-work-items":"工作项","shared-templates":"模板","shared-pages":"页面与小应用"]
private let nativeOrgFlags = [("files", "文件与源码"), ("controls", "任务控制"), ("edits", "数据编辑"), ("queue", "工作排队"), ("assistantInput", "具名助手输入"), ("approvals", "参与逐次审批")]
private func projectFields(_ project: NativeOrgRecord, _ fields: NativeOrgRecord) throws -> NativeOrgRecord { var result = fields; result["projectId"] = text(project,"id"); result["projectRevision"] = try number(project,"revision"); return result }
private func audienceName(_ grant: NativeOrgRecord, _ org: NativeOrgRecord) -> String {
    let audience = grant["audience"] as? NativeOrgRecord ?? [:]
    if text(audience,"kind") == "account" { return text(audience,"accountId") }
    if text(audience,"kind") == "department" { return (rows(org,"departments").first { text($0,"id") == text(audience,"departmentId") }.map { text($0,"name") } ?? "原部门") + (yes(audience,"descendants") ? "及下级部门" : "") }
    return "整个组织（仍需项目成员资格）"
}

@MainActor final class NativeOrganizationModel: ObservableObject {
    let source: PortalClient
    let pairingId: String
    var hostId: String { source.host.id }
    var accountId: String { source.host.accountId }
    @Published private(set) var directory: [NativeOrgRecord] = []
    @Published private(set) var invitations: [NativeOrgRecord] = []
    @Published private(set) var organization: NativeOrgRecord?
    @Published private(set) var pending: OrganizationCommand?
    @Published private(set) var busy = false
    @Published private(set) var journalReady = true
    @Published var problem = ""
    @Published private(set) var notice = ""
    private var selected: String?
    private let store = DeviceStore()
    private let journal: String
    private var client: PortalClient?
    private var work: Task<Void, Never>?
    private var active = true
    init(source: PortalClient, pairingId: String) {
        self.source = source; self.pairingId = pairingId
        journal = "organizations:\(source.host.id):\(source.host.accountId):\(source.host.deviceId):\(pairingId)"
        do { let saved = try store.draft(journal); if !saved.isEmpty { let original = try JSONDecoder().decode(OrganizationCommand.self, from: Data(saved.utf8)); try original.validate(); pending = original } }
        catch { journalReady = false; problem = "原组织待续记录无法读取，保留原记录并停止新写入。" }
    }
    var editable: Bool { !busy && pending == nil && journalReady }
    func run(_ action: @escaping @MainActor () async throws -> Void) {
        guard active, !busy else { return }; busy = true; problem = journalReady ? "" : "原组织待续记录无法读取，保留原记录并停止新写入。"
        work = Task { do { try await action() } catch is CancellationError { } catch { if active { problem = error.localizedDescription; if let status = (error as? PortalError)?.status, [401,403,404].contains(status) { organization = nil } } }; if active { busy = false } }
    }
    func start() { guard client == nil else { return }; run { let original = await self.source.fork(); guard self.active else { await original.close(); return }; self.client = original; try await self.load() } }
    private func selectedClient() throws -> PortalClient { guard let client else { throw PortalError("原电脑连接不可用。") }; return client }
    private func session() async throws -> NativeOrgRecord {
        let current = try await selectedClient().session()
        guard current["pairingId"] as? String == pairingId, current["accountId"] as? String == source.host.accountId, current["deviceId"] as? String == source.host.deviceId else { throw PortalError("原配对身份已变化，不用另一账户续办。") }; return current
    }
    private func array(_ path: String) async throws -> [NativeOrgRecord] { guard let values = try await selectedClient().request(path) as? [NativeOrgRecord] else { throw PortalError("原组织目录格式不可用。") }; return values }
    func load() async throws {
        _ = try await session(); let list = try await array("/remote/api/organizations"), invites = try await array("/remote/api/organization-invitations")
        guard active else { return }; directory = list; invitations = invites
        if let id = selected { guard let value = try await selectedClient().request(try orgPath(id)) as? NativeOrgRecord else { throw PortalError("原组织内容不可用。") }; if active && selected == id { organization = value } }
    }
    func refresh() { run { try await self.load() } }
    func open(_ id: String) { run { _ = try orgPath(id); self.selected = id; self.organization = nil; try await self.load() } }
    func back() { guard !busy else { return }; selected = nil; organization = nil }
    func command(_ org: NativeOrgRecord, fields: NativeOrgRecord, title: String, accept: Bool = false) throws -> OrganizationCommand {
        guard active,!busy,pending==nil,journalReady else { throw PortalError("先处理原组织请求记录。") }; var body = fields
        if !accept { body["revision"] = try number(org,"revision") }
        let fingerprint=String(decoding:try JSONSerialization.data(withJSONObject:body,options:[.sortedKeys,.withoutEscapingSlashes]),as:UTF8.self)
        body["requestId"]=try store.requestID(journal+":intent:"+text(org,"id")+":"+(accept ? "accept":text(fields,"action")),text:fingerprint)
        return try OrganizationCommand(host: source.host, pairingId: pairingId, organizationId: text(org,"id"), title: title, body: body, accept: accept)
    }
    private func record(_ command: OrganizationCommand) throws { guard journalReady else { throw PortalError("原请求记录尚未恢复。") }; try store.draft(journal,text: String(decoding: JSONEncoder().encode(command),as: UTF8.self)); pending = command }
    private func clear(_ command: OrganizationCommand) throws { try store.draft(journal + ":last", text: String(decoding: JSONEncoder().encode(command),as: UTF8.self)); try store.draft(journal,text: ""); pending = nil }
    private func finish(_ command:OrganizationCommand)throws{let fields=try command.body();try store.finishRequestID(journal+":intent:"+command.organizationId+":"+(command.accept ? "accept":text(fields,"action")),requestId:command.requestId());try clear(command)}
    private func receipt(_ command: OrganizationCommand) async throws -> NativeOrgRecord? {
        guard let reply = try await selectedClient().request(try command.receiptPath()) as? NativeOrgRecord else { throw PortalError("原回执格式不可用。") }
        if reply["result"] is NSNull { return nil }
        guard let result = reply["result"] as? NativeOrgRecord, try command.accepts(result) else { throw PortalError("原回执与组织或项目不匹配，保留待续请求。") }; return result
    }
    func submit(_ command: OrganizationCommand, completed: @escaping () -> Void = {}) {
        run {
            if let pending = self.pending { guard pending == command else { throw PortalError("先处理原组织请求，不替换其字段。") } }
            guard command.belongs(host: self.source.host, session: try await self.session()) else { throw PortalError("原电脑或配对已变化。") }
            try Task.checkCancellation(); try self.record(command); try Task.checkCancellation()
            do { let result = try await self.selectedClient().request(try command.path(), method: "POST", value: try command.body()); guard try command.accepts(result) else { throw PortalError("原响应没有对应的组织/项目回执，结果待确认。") } }
            catch let error as PortalError { if let status = error.status, (400..<500).contains(status), ![408,429].contains(status) { if try await self.receipt(command) == nil { try self.clear(command); throw error } } else { throw error } }
            guard self.active else { return }; try self.finish(command); self.notice = "已记录：" + command.title; completed(); try await self.load()
        }
    }
    func readReceipt() { guard let command = pending else { return }; run { guard command.belongs(host: self.source.host,session: try await self.session()) else { throw PortalError("只能读取原配对的请求。") }; if try await self.receipt(command) == nil { self.notice = "尚无原回执，请保留原请求并明确续办。" } else { try self.finish(command); self.notice = "已找到原回执：" + command.title; try await self.load() } } }
    func stopWaiting() { guard !busy, let command = pending else { return }; do { try clear(command); notice = "仅结束本机等待；原请求/结果仍在原宿主，没有取消或重做。" } catch { problem = error.localizedDescription } }
    func stop() { active = false; work?.cancel(); let original = client; client = nil; Task { await original?.close() } }
}

private struct NativeOrganizationEdit: Identifiable {
    let id = UUID(); let kind: String; let org: NativeOrgRecord; var subject: NativeOrgRecord?; var project: NativeOrgRecord?; var resource: NativeOrgRecord?
}
private struct NativeOrganizationConfirm: Identifiable { let id = UUID(); let command: OrganizationCommand; let detail: String }

struct NativeOrganizationsView: View {
    @ObservedObject var model: NativeOrganizationModel
    @Environment(\.dismiss) private var dismiss
    @State private var editor: NativeOrganizationEdit?
    @State private var confirmation: NativeOrganizationConfirm?
    var body: some View {
        NavigationStack {
            List {
                if !model.problem.isEmpty { Text(model.problem).foregroundStyle(.red) }
                if !model.notice.isEmpty { Text(model.notice).font(.caption) }
                if let pending = model.pending { Section("原结果待确认") { Text(pending.title); Text((try? pending.requestId()) ?? "原请求编号不可用").font(.caption).textSelection(.enabled); Button("读取原回执") { model.readReceipt() }; Button("续办原内容") { model.submit(pending) }; Button("仅结束本机等待，原回执保留") { model.stopWaiting() } }.disabled(model.busy) }
                if let org = model.organization {
                    Section { Button("组织目录") { model.back() }.disabled(model.busy); Text(text(org,"name")).font(.headline); Text("上次读取修订 " + String((org["revision"] as? Int) ?? 0)).font(.caption) }
                    if let guest=org["guestAccess"] as? NativeOrgRecord{Section("限定访客"){Text("访问到期："+nativeGuestTime(guest["expiresAt"]));Text("只有当前列出的原资源，无组织、部门、项目管理或本机目录权限。").font(.caption)}}
                    if rows(org,"members").contains(where: { text($0,"accountId") == model.accountId && text($0,"role") == "owner" }) { Section { Button("修改组织名称") { editor = .init(kind:"rename",org:org) }; Button("归档组织",role:.destructive) { ask(org,["action":"archive","archived":true],"归档组织","停止后续资源访问，保留原任务与历史。") } }.disabled(!model.editable) }
                    members(org);guests(org); departments(org); projects(org); resources(org)
                } else { directory }
            }
            .navigationTitle("组织与项目")
            .toolbar { ToolbarItem(placement:.cancellationAction) { Button("原电脑") { dismiss() } }; ToolbarItem(placement:.primaryAction) { Button("刷新") { model.refresh() }.disabled(model.busy) } }
            .overlay { if model.busy { ProgressView().accessibilityLabel("正在处理原组织请求") } }
            .onAppear { model.start() }
            .sheet(item:$editor) { value in if value.kind=="invite-guest"{NativeOrganizationGuestEditor(model:model,org:value.org)}else{NativeOrganizationEditor(model:model,edit:value)} }
            .alert(item:$confirmation) { value in Alert(title:Text(value.command.title),message:Text(value.detail),primaryButton:.destructive(Text("确认本次变更")){model.submit(value.command)},secondaryButton:.cancel()) }
        }
    }
    private var directory: some View {
        Group {
            if !model.invitations.isEmpty { Section("我的组织邀请") { ForEach(Array(model.invitations.enumerated()),id:\.offset) { _, invitation in VStack(alignment:.leading) { Text(text(invitation,"organizationName"));Text("邀请到期："+nativeGuestTime(invitation["expiresAt"])).font(.caption);if text(invitation,"kind")=="guest"{Text("限定访客 · 访问到期："+nativeGuestTime(invitation["accessExpiresAt"]));NativeGuestScopeSummary(resources:rows(invitation,"resources"));Text("仅这些明确原资源，没有组织/部门/项目管理资格。").font(.caption)}; Button("接受这个原邀请") { do { let guest=text(invitation,"kind")=="guest";confirmation = .init(command:try model.command(["id":text(invitation,"organizationId")],fields:["invitationId":text(invitation,"invitationId")],title:guest ? "接受限定访客邀请":"接受组织邀请",accept:true),detail:guest ? "以原配对账户接受以上准确范围和到期时间，不取得组织、部门或项目管理资格。":"以原配对账户加入此组织。") } catch { model.problem = error.localizedDescription } }.disabled(!model.editable) } } } }
            Section("当前配对账户的组织") { ForEach(Array(model.directory.enumerated()),id:\.offset) { _, org in Button { model.open(text(org,"id")) } label: { VStack(alignment:.leading) { Text(text(org,"name")); Text(text(org,"role")).font(.caption) } }.disabled(model.busy) }; if model.directory.isEmpty { Text("尚无组织，可由原宿主主人创建并邀请。") } }
        }
    }
    private func ask(_ org:NativeOrgRecord,_ fields:NativeOrgRecord,_ title:String,_ detail:String) { guard model.editable else { return }; do { confirmation = .init(command:try model.command(org,fields:fields,title:title),detail:detail) } catch { model.problem = error.localizedDescription } }
    @ViewBuilder private func members(_ org:NativeOrgRecord) -> some View {
        Section("组织成员") {
            ForEach(Array(rows(org,"members").filter{text($0,"role") != "guest"}.enumerated()),id:\.offset) { _, member in VStack(alignment:.leading) {
                Text(text(member,"accountId") + " · " + text(member,"role"))
                if yes(member,"manageable") { HStack { Button(text(member,"role") == "admin" ? "设为成员" : "设为管理员") { ask(org,["action":"set-member-role","accountId":text(member,"accountId"),"role":text(member,"role") == "admin" ? "member":"admin"],"更改原成员角色","旧邀请按当前角色规则处理。") }; Button("移除",role:.destructive) { ask(org,["action":"remove-member","accountId":text(member,"accountId")],"移除组织成员","撤回其项目/部门资格，所拥有项目按原规则承接；原工作与凭据不搬移。") } }.disabled(!model.editable) }
            } }
            if yes(org,"canManage") { Button("邀请指定账户") { editor = .init(kind:"invite",org:org) }.disabled(!model.editable);Button("邀请限定范围访客"){editor = .init(kind:"invite-guest",org:org)}.disabled(!model.editable); ForEach(Array(rows(org,"invitations").filter{text($0,"kind") != "guest"}.enumerated()),id:\.offset) { _, invitation in HStack { Text(text(invitation,"accountId")); Button("撤回原邀请",role:.destructive) { ask(org,["action":"cancel-invitation","invitationId":text(invitation,"id")],"撤回原邀请","撤回这个指定账户的待接受邀请。") }.disabled(!model.editable) } } }
        }
    }
    @ViewBuilder private func guests(_ org:NativeOrgRecord)->some View{
        Section("限定资源访客"){
            ForEach(Array(rows(org,"members").filter{text($0,"role")=="guest"&&$0["guest"] is NativeOrgRecord}.enumerated()),id:\.offset){_,member in let guest=member["guest"] as? NativeOrgRecord ?? [:];VStack(alignment:.leading,spacing:7){Text(text(member,"accountId")+" · 访客");Text("访问到期："+nativeGuestTime(guest["expiresAt"])).font(.caption);NativeGuestScopeSummary(resources:rows(guest,"resources"),organization:org);if yes(org,"canManage"){Button("撤销此原访客",role:.destructive){ask(org,["action":"revoke-guest","accountId":text(member,"accountId"),"joinId":text(member,"joinId")],"撤销此原访客","撤回这个原成员代次的未来访问；原历史和请求保留，不取消或重做工作。")}.disabled(!model.editable)}}}
            ForEach(Array(rows(org,"invitations").filter{text($0,"kind")=="guest"}.enumerated()),id:\.offset){_,invitation in let guest=invitation["guest"] as? NativeOrgRecord ?? [:];VStack(alignment:.leading,spacing:7){Text(text(invitation,"accountId")+" · 访客邀请待接受");Text("邀请到期："+nativeGuestTime(invitation["expiresAt"])).font(.caption);Text("访问到期："+nativeGuestTime(guest["expiresAt"])).font(.caption);NativeGuestScopeSummary(resources:rows(guest,"resources"),organization:org);if yes(org,"canManage"){Button("撤回访客邀请",role:.destructive){ask(org,["action":"cancel-invitation","invitationId":text(invitation,"id")],"撤回原访客邀请","只撤回这个尚未接受的原邀请。")}.disabled(!model.editable)}}}
        }
    }
    @ViewBuilder private func departments(_ org:NativeOrgRecord) -> some View {
        Section("部门") { ForEach(Array(rows(org,"departments").enumerated()),id:\.offset) { _, department in VStack(alignment:.leading) { Text(text(department,"name")); if let parent=rows(org,"departments").first(where:{text($0,"id")==text(department,"parentId")}) { Text("上级：" + text(parent,"name")).font(.caption) }; Text(strings(department,"members").joined(separator:"、")).font(.caption)
            if yes(org,"canManage") { HStack { Button("修改") { editor = .init(kind:"department",org:org,subject:department) }; Button("移除",role:.destructive) { ask(org,["action":"remove-department","id":text(department,"id")],"移除部门","先移走子部门和资源；相关规则和待接受邀请会撤回。") } }.disabled(!model.editable) }
        } }; if yes(org,"canManage") { Button("新增部门") { editor = .init(kind:"department",org:org) }.disabled(!model.editable) } }
    }
    @ViewBuilder private func projects(_ org:NativeOrgRecord) -> some View {
        Section("项目归属") { ForEach(Array(rows(org,"projects").enumerated()),id:\.offset) { _, project in projectCard(project,org) } }
    }
    private func projectCard(_ project:NativeOrgRecord,_ org:NativeOrgRecord) -> some View {
        VStack(alignment:.leading,spacing:8) {
            Text(text(project,"name")).font(.headline); Text("owner " + text(project,"ownerAccountId") + (yes(project,"archived") ? " · 已归档":"")).font(.caption)
            ForEach(Array(rows(project,"members").enumerated()),id:\.offset) { _, member in HStack { Text(text(member,"accountId")); if text(member,"accountId") != text(project,"ownerAccountId") && (yes(project,"canManage") || text(member,"accountId") == model.accountId) { Button(yes(project,"canManage") ? "移除":"退出",role:.destructive) { do { var fields:NativeOrgRecord=["action":yes(project,"canManage") ? "remove-project-member":"leave-project","joinId":text(member,"joinId")]; if yes(project,"canManage") { fields["accountId"] = text(member,"accountId") }; ask(org,try projectFields(project,fields),"退出或移除原项目成员","仅撤回此项目成员代次的访问；组织和其他项目不变。") } catch { model.problem = error.localizedDescription } }.disabled(!model.editable) } } }
            if yes(project,"canManage") { HStack { Button("项目名称") { editor = .init(kind:"project-name",org:org,project:project) }; Button(yes(project,"archived") ? "恢复":"归档") { do { ask(org,try projectFields(project,["action":"archive-project","archived":!yes(project,"archived")]),"更改项目归档","项目边界和历史保留，后续访问仍按当前成员和规则。") } catch { model.problem = error.localizedDescription } } }.disabled(!model.editable)
                if !yes(project,"archived") { HStack { Button("加入组织成员") { editor = .init(kind:"project-add",org:org,project:project) }; Button("交接 owner") { editor = .init(kind:"project-transfer",org:org,project:project) }.disabled(rows(project,"members").count<2) }.disabled(!model.editable) }
            }
        }
    }
    @ViewBuilder private func resources(_ org:NativeOrgRecord) -> some View {
        Section("资源与当前权限") { ForEach(Array(rows(org,"resources").enumerated()),id:\.offset) { _, resource in resourceCard(resource,org) } }
    }
    private func resourceCard(_ resource:NativeOrgRecord,_ org:NativeOrgRecord) -> some View {
        VStack(alignment:.leading,spacing:8) {
            Text(text(resource,"label")); Text(nativeOrgScopeNames[text(resource,"scope")] ?? "原共享资源").font(.caption)
            if let access=resource["access"] as? NativeOrgRecord { Text(text(access,"role") + " · " + nativeOrgFlags.filter{yes(access,$0.0)}.map(\.1).joined(separator:"、")).font(.caption) } else { Text("当前账户没有数据访问").font(.caption) }
            if yes(resource,"canManage"), resource["allowedFlags"] is [String] { Button("增加本资源规则") { editor = .init(kind:"grant",org:org,resource:resource) }.disabled(!model.editable)
                ForEach(Array(rows(org,"grants").filter{text($0,"scope")==text(resource,"scope")&&text($0,"resourceId")==text(resource,"id")}.enumerated()),id:\.offset) { _, grant in VStack(alignment:.leading) { Text(text(grant,"decision") + " · " + audienceName(grant,org)).font(.caption); HStack { Button("编辑规则") { editor = .init(kind:"grant",org:org,subject:grant,resource:resource) }; Button("撤回",role:.destructive) { ask(org,["action":"remove-grant","id":text(grant,"id")],"撤回原资源规则","按其他当前规则和项目边界重新计算访问。") } }.disabled(!model.editable) } }
            }
        }
    }
}

private struct NativeOrganizationEditor: View {
    @ObservedObject var model:NativeOrganizationModel
    let edit:NativeOrganizationEdit
    @Environment(\.dismiss) private var dismiss
    @State private var name:String
    @State private var account:String
    @State private var department:String
    @State private var picked:Set<String>
    @State private var audienceKind:String
    @State private var descendants:Bool
    @State private var decision:String
    @State private var role:String
    @State private var flags:Set<String>
    @State private var problem=""
    init(model:NativeOrganizationModel,edit:NativeOrganizationEdit) {
        self.model=model;self.edit=edit
        let item=edit.subject ?? [:],audience=item["audience"] as? NativeOrgRecord ?? [:],access=item["access"] as? NativeOrgRecord ?? [:]
        _name=State(initialValue:edit.kind=="project-name" ? text(edit.project!,"name") : edit.kind=="rename" ? text(edit.org,"name"):text(item,"name"))
        _account=State(initialValue:text(audience,"accountId"));_department=State(initialValue:edit.kind=="department" ? text(item,"parentId"):text(audience,"departmentId"));_picked=State(initialValue:Set(strings(item,"members")))
        _audienceKind=State(initialValue:text(audience,"kind").isEmpty ? "organization":text(audience,"kind"));_descendants=State(initialValue:yes(audience,"descendants"));_decision=State(initialValue:text(item,"decision").isEmpty ? "allow":text(item,"decision"));_role=State(initialValue:text(access,"role").isEmpty ? "viewer":text(access,"role"));_flags=State(initialValue:Set(nativeOrgFlags.filter{yes(access,$0.0)}.map(\.0)))
    }
    private var title:String { ["rename":"组织名称","invite":"邀请原账户","department":"部门设置","project-name":"项目名称","project-add":"加入原组织成员","project-transfer":"交接项目 owner"][edit.kind] ?? "本资源访问规则" }
    var body:some View {
        NavigationStack { Form {
            if !problem.isEmpty { Text(problem).foregroundStyle(.red) };if !model.problem.isEmpty { Text(model.problem).foregroundStyle(.red) }
            Section {
                if ["rename","department","project-name"].contains(edit.kind) { TextField("显示名称",text:$name) }
                if edit.kind=="invite" { TextField("指定配对账户 ID",text:$account).textInputAutocapitalization(.never).autocorrectionDisabled() }
                if ["project-add","project-transfer"].contains(edit.kind) { let project=edit.project!,choices=edit.kind=="project-add" ? rows(edit.org,"members").filter{candidate in text(candidate,"role") != "guest" && !rows(project,"members").contains{text($0,"accountId")==text(candidate,"accountId")}}:rows(project,"members").filter{text($0,"accountId") != text(project,"ownerAccountId")};choice("选择原成员",$account,choices.map{(text($0,"accountId"),text($0,"accountId"))});if edit.kind=="project-transfer" { Text("原 owner 保留成员身份；项目管理权交给所选当前成员，原任务与凭据不搬移。").font(.caption) } }
                if edit.kind=="department" { choice("上级部门",$department,[("","无上级部门")]+rows(edit.org,"departments").filter{text($0,"id") != text(edit.subject ?? [:],"id")}.map{(text($0,"id"),text($0,"name"))}) }
                if ["invite","department"].contains(edit.kind) { let members=rows(edit.org,edit.kind=="invite" ? "departments":"members").filter{edit.kind=="invite"||text($0,"role") != "guest"};ForEach(Array(members.enumerated()),id:\.offset) { _, row in let id=text(row,edit.kind=="invite" ? "id":"accountId");Toggle(edit.kind=="invite" ? text(row,"name"):id,isOn:Binding(get:{picked.contains(id)},set:{if $0 {picked.insert(id)} else {picked.remove(id)}})) } }
                if edit.kind=="grant" { grantFields }
            }.disabled(!model.editable)
        }.navigationTitle(title).toolbar { ToolbarItem(placement:.cancellationAction) { Button("返回") { dismiss() }.disabled(model.busy) };ToolbarItem(placement:.confirmationAction) { Button("保存本次变更") { do { problem="";let command=try model.command(edit.org,fields:fields(),title:title);model.submit(command){dismiss()} } catch { problem=error.localizedDescription } }.disabled(!model.editable) } }
        }
    }
    private func choice(_ label:String,_ selection:Binding<String>,_ options:[(String,String)]) -> some View { Picker(label,selection:selection) { Text("明确选择").tag("");ForEach(Array(options.enumerated()),id:\.offset) { _, value in Text(value.1).tag(value.0) } } }
    @ViewBuilder private var grantFields:some View {
        choice("受众",$audienceKind,[("organization","整个组织"),("department","部门"),("account","指定成员")]).disabled(edit.subject != nil)
        if audienceKind=="account" { choice("原成员",$account,rows(edit.org,"members").filter{text($0,"role") != "guest"||decision=="deny"}.map{(text($0,"accountId"),text($0,"accountId"))}).disabled(edit.subject != nil) }
        if audienceKind=="department" { choice("原部门",$department,rows(edit.org,"departments").map{(text($0,"id"),text($0,"name"))}).disabled(edit.subject != nil);Toggle("包含下级部门",isOn:$descendants) }
        choice("规则决定",$decision,[("allow","允许"),("deny","拒绝")])
        if decision=="allow",let resource=edit.resource,let maximum=resource["maximum"] as? NativeOrgRecord { choice("访问角色",$role,[("viewer","查看")]+(text(maximum,"role")=="participant"&&text(resource,"scope") != "shared-templates" ? [("participant","参与")]:[]));ForEach(Array(nativeOrgFlags.filter{strings(resource,"allowedFlags").contains($0.0)&&yes(maximum,$0.0)}.enumerated()),id:\.offset) { _, item in Toggle(item.1,isOn:Binding(get:{flags.contains(item.0)},set:{if $0 {flags.insert(item.0)} else {flags.remove(item.0)}})).disabled(item.0 != "files"&&role != "participant") } }
        Text("项目成员资格和本机委派上限继续生效；参与审批不等于自动批准动作。").font(.caption)
    }
    private func fields() throws -> NativeOrgRecord {
        switch edit.kind {
        case "rename":guard !name.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else {throw PortalError("填写显示名称。")};return ["action":"rename","name":name]
        case "invite":guard account.range(of:"^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$",options:.regularExpression) != nil else {throw PortalError("填写指定账户 ID。")};return ["action":"invite","accountId":account,"departmentIds":Array(picked)]
        case "department":guard !name.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else {throw PortalError("填写部门名称。")};var result:NativeOrgRecord=["action":"save-department","name":name,"parentId":department.isEmpty ? NSNull():department as Any,"members":Array(picked)];if let item=edit.subject {result["id"]=text(item,"id")};return result
        case "project-name":guard !name.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else {throw PortalError("填写项目名称。")};return try projectFields(edit.project!,["action":"rename-project","name":name])
        case "project-add":guard let member=rows(edit.org,"members").first(where:{text($0,"accountId")==account&&text($0,"role") != "guest"}) else {throw PortalError("选择原组织成员。")};return try projectFields(edit.project!,["action":"add-project-member","accountId":account,"organizationJoinId":text(member,"joinId")])
        case "project-transfer":guard let project=edit.project,account != text(project,"ownerAccountId"),let member=rows(project,"members").first(where:{text($0,"accountId")==account}) else {throw PortalError("选择另一当前项目成员。")};return try projectFields(project,["action":"transfer-project","accountId":account,"joinId":text(member,"joinId")])
        default:
            guard let resource=edit.resource else {throw PortalError("原资源不可用。")};var audience:NativeOrgRecord=["kind":audienceKind]
            if audienceKind=="account" {guard !account.isEmpty else {throw PortalError("选择原成员。")};audience["accountId"]=account}
            if audienceKind=="department" {guard !department.isEmpty else {throw PortalError("选择原部门。")};audience["departmentId"]=department;audience["descendants"]=descendants}
            var result:NativeOrgRecord=["action":"save-grant","scope":text(resource,"scope"),"resourceId":text(resource,"id"),"audience":audience,"decision":decision]
            if decision=="allow" {let maximum=resource["maximum"] as? NativeOrgRecord ?? [:];var access:NativeOrgRecord=["role":role];for item in nativeOrgFlags {access[item.0]=flags.contains(item.0)&&yes(maximum,item.0)&&(item.0=="files"||role=="participant")};result["access"]=access};return result
        }
    }
}
