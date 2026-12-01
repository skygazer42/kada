import SwiftUI
import KadaKit

// Fixed Rakazo guest-only Space invite and explicit removal adapted to native current Organizations.
// Sources/licenses: third_party/Rakazo/NATIVE-GUEST-SOURCES.json; no external identity/runtime copied.
private func guestText(_ row:NativeOrgRecord,_ key:String)->String{row[key] as? String ?? ""}
private func guestYes(_ row:NativeOrgRecord,_ key:String)->Bool{row[key] as? Bool==true}
private func guestRows(_ row:NativeOrgRecord,_ key:String)->[NativeOrgRecord]{row[key] as? [NativeOrgRecord] ?? []}
private let guestScopeLabels=["shared-threads":"会话","shared-rooms":"团队","shared-work-items":"工作项","shared-templates":"模板","shared-pages":"页面"]
private let guestFlagLabels=[("files","文件与源码"),("controls","任务控制"),("edits","编辑数据"),("queue","排队"),("assistantInput","具名助手输入"),("approvals","逐次审批参与")]
func nativeGuestTime(_ value:Any?)->String{guard let milliseconds=value as? Double else{return "原时间不可用"};return Date(timeIntervalSince1970:milliseconds/1000).formatted(date:.abbreviated,time:.shortened)}
private func guestKey(_ row:NativeOrgRecord)->String{guestText(row,"scope")+":"+guestText(row,"id")}
private func guestAccess(_ row:NativeOrgRecord)->String{(guestText(row,"role")=="participant" ? "可参与":"可查看")+" · "+guestFlagLabels.filter{guestYes(row,$0.0)}.map(\.1).joined(separator:"、")}
struct NativeGuestScopeSummary:View{
    let resources:[NativeOrgRecord];var organization:NativeOrgRecord?
    var body:some View{ForEach(Array(resources.enumerated()),id:\.offset){_,row in let id=guestText(row,"resourceId").isEmpty ? guestText(row,"id"):guestText(row,"resourceId"),resource=organization.flatMap{guestRows($0,"resources").first{guestText($0,"scope")==guestText(row,"scope")&&guestText($0,"id")==id}};VStack(alignment:.leading,spacing:3){Text((guestScopeLabels[guestText(row,"scope")] ?? "资源")+" · "+(resource.map{guestText($0,"label")} ?? (guestText(row,"label").isEmpty ? id:guestText(row,"label")))).font(.caption.weight(.semibold));if let access=row["access"] as? NativeOrgRecord{Text(guestAccess(access)).font(.caption)};if let project=row["projectId"] as? String{Text("原项目："+project).font(.caption)}}}}
}
struct NativeOrganizationGuestEditor:View{
    @ObservedObject var model:NativeOrganizationModel;let org:NativeOrgRecord
    @Environment(\.dismiss) private var dismiss
    @State private var account="";@State private var invitationExpiry=Date().addingTimeInterval(86400);@State private var accessExpiry=Date().addingTimeInterval(7*86400);@State private var project="";@State private var selected:[String:NativeOrgRecord]=[:];@State private var problem=""
    private var resources:[NativeOrgRecord]{guestRows(org,"resources").filter{row in !guestYes(row,"archived")&&(row["projectId"]==nil||guestRows(org,"projects").contains{guestText($0,"id")==guestText(row,"projectId") && !guestYes($0,"archived")})}}
    private var accounts:[String]{(org["pairedAccounts"] as? [String] ?? []).filter{account in !guestRows(org,"members").contains{guestText($0,"accountId")==account&&guestText($0,"role") != "guest"}}}
    var body:some View{NavigationStack{Form{
        if !problem.isEmpty{Text(problem).foregroundStyle(.red)};if !model.problem.isEmpty{Text(model.problem).foregroundStyle(.red)}
        Section("限定范围"){Text("只给明确资源，到期停止；不授予组织、部门、项目管理或本机目录权限。").font(.caption);if accounts.isEmpty{TextField("准确已有配对账户 ID",text:$account).textInputAutocapitalization(.never).autocorrectionDisabled()}else{Picker("现有配对账户",selection:$account){Text("明确选择").tag("");ForEach(accounts,id:\.self){Text($0).tag($0)}}};DatePicker("邀请到期（七天内）",selection:$invitationExpiry,displayedComponents:[.date,.hourAndMinute]);DatePicker("访问到期（晚于邀请，九十天内）",selection:$accessExpiry,displayedComponents:[.date,.hourAndMinute]);Text("到期时间按当前设备时区显示；命令保存原绝对时刻。").font(.caption)}.disabled(!model.editable)
        Section("原资源选择"){Picker("项目筛选",selection:$project){Text("所有已登记资源").tag("");ForEach(Array(guestRows(org,"projects").filter{!guestYes($0,"archived")}.enumerated()),id:\.offset){_,project in Text(guestText(project,"name")).tag(guestText(project,"id"))}};Text("已选 \(selected.count) 项（筛选外仍保留）："+resources.filter{selected[guestKey($0)] != nil}.map{guestText($0,"label")}.joined(separator:"、")).font(.caption)}
        ForEach(Array(resources.filter{project.isEmpty||guestText($0,"projectId")==project}.enumerated()),id:\.offset){_,resource in resourceRow(resource)}
    }.navigationTitle("邀请限定范围访客").toolbar{ToolbarItem(placement:.cancellationAction){Button("返回；未知请求保留"){dismiss()}.disabled(model.busy)};ToolbarItem(placement:.confirmationAction){Button("提交原邀请"){save()}.disabled(!model.editable)}}}
    private func normalized(_ resource:NativeOrgRecord,role:String,flags:Set<String>)->NativeOrgRecord{let maximum=resource["maximum"] as? NativeOrgRecord ?? [:];var access:NativeOrgRecord=["role":role];for item in guestFlagLabels{access[item.0]=flags.contains(item.0)&&guestYes(maximum,item.0)&&(item.0=="files"||role=="participant")};return access}
    private func resourceRow(_ resource:NativeOrgRecord)->some View{let key=guestKey(resource),current=selected[key],maximum=resource["maximum"] as? NativeOrgRecord ?? [:];return Section{
        Toggle(guestText(resource,"label"),isOn:Binding(get:{selected[key] != nil},set:{if $0{selected[key]=normalized(resource,role:"viewer",flags:[])}else{selected.removeValue(forKey:key)}})).disabled(!model.editable)
        Text((guestScopeLabels[guestText(resource,"scope")] ?? "资源")+" · "+guestText(resource,"id")).font(.caption)
        if let current{let role=guestText(current,"role");Picker("受邀访问",selection:Binding(get:{guestText(selected[key] ?? [:],"role")},set:{next in selected[key]=normalized(resource,role:next,flags:Set(guestFlagLabels.filter{guestYes(current,$0.0)}.map(\.0)))})){Text("查看").tag("viewer");if guestText(maximum,"role")=="participant",guestText(resource,"scope") != "shared-templates"{Text("参与").tag("participant")}}.disabled(!model.editable)
            ForEach(Array(guestFlagLabels.filter{(resource["allowedFlags"] as? [String] ?? []).contains($0.0)&&guestYes(maximum,$0.0)}.enumerated()),id:\.offset){_,item in Toggle(item.1,isOn:Binding(get:{guestYes(selected[key] ?? [:],item.0)},set:{checked in var flags=Set(guestFlagLabels.filter{guestYes(selected[key] ?? [:],$0.0)}.map(\.0));if checked{flags.insert(item.0)}else{flags.remove(item.0)};selected[key]=normalized(resource,role:role,flags:flags)})).disabled(!model.editable||(item.0 != "files"&&role != "participant"))}
        }
    }}
    private func save(){do{problem="";let now=Date();guard account.range(of:"^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$",options:.regularExpression) != nil,(1...64).contains(selected.count),invitationExpiry>now,invitationExpiry<=now.addingTimeInterval(7*86400),accessExpiry>invitationExpiry,accessExpiry<=now.addingTimeInterval(90*86400) else{throw PortalError("选择准确已有账户、1–64 项资源，邀请七天内到期，访问更晚且在九十天内。")};let input:NativeOrgRecord=["action":"invite-guest","accountId":account,"expiresAt":Int(invitationExpiry.timeIntervalSince1970*1000),"accessExpiresAt":Int(accessExpiry.timeIntervalSince1970*1000),"resources":resources.filter{selected[guestKey($0)] != nil}.map{row->NativeOrgRecord in var resource:NativeOrgRecord=["scope":guestText(row,"scope"),"resourceId":guestText(row,"id"),"access":selected[guestKey(row)]!];if let project=row["projectId"] as? String{resource["projectId"]=project};return resource}];let command=try model.command(org,fields:input,title:"邀请限定范围访客");model.submit(command){dismiss()}}catch{problem=error.localizedDescription}}
}
