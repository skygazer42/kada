import SwiftUI
import KadaKit
import UserNotifications
import BackgroundTasks
import UniformTypeIdentifiers
import UIKit

@main struct KadaApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @StateObject private var model = MobileModel()
    @StateObject private var notices = NativeNotices.shared
    @Environment(\.scenePhase) private var scenePhase
    init() { BackgroundUpdates.register() }
    var body: some Scene {
        WindowGroup { ContentView().environmentObject(model).onOpenURL { url in model.openURL(url) }.onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in if let url = activity.webpageURL { model.openURL(url) } }.onReceive(notices.$target) { if let target = $0 { model.openNotice(target) } } }
        .onChange(of: scenePhase) { _, phase in if phase == .background { BackgroundUpdates.schedule() } }
    }
}

@MainActor final class MobileModel: ObservableObject {
    @Published var hosts: [PortalHost] = []
    @Published var selected: PortalHost?
    @Published var pairing = ""
    @Published var relay = false
    @Published var problem = ""
    @Published var busy = false
    @Published var conversations: [[String: Any]] = []
    @Published var conversation: String?
    @Published var view: [String: Any] = [:]
    @Published var session: [String: Any] = [:]
    @Published var approvals: [[String: Any]] = []
    @Published var text = ""
    @Published var attachments: [String] = []
    @Published var sharedFile: URL?
    @Published var discovered: [String: [String]] = [:]
    @Published var organizationOpen = false
    @Published var sharedWorkOpen = false
    @Published var sharedLibraryOpen = false
    @Published var assistantSettingsOpen = false
    @Published var teamSettingsOpen = false
    @Published var projectSettingsOpen = false
    @Published var cloudDesktopsOpen = false
    @Published var workflowTarget:NativeWorkflowTarget?
    @Published var workflowSchedulesOpen=false
    @Published var appConnectionsOpen=false
    let voice = NativeVoiceController()
    private let store = DeviceStore()
    private var identity: DeviceIdentity?
    private var client: PortalClient?
    var organizationClient: PortalClient? { client }
    private var refreshTask: Task<Void, Never>?
    init() { do { hosts = try store.hosts(); identity = try DeviceIdentity.load() } catch { problem = error.localizedDescription } }
    func perform(_ work: @escaping @MainActor () async throws -> Void) {
        guard !busy else { return }; busy = true; problem = ""
        Task { do { try await work() } catch { problem = error.localizedDescription }; busy = false }
    }
    func pair() { perform { let host = try await Pairing.redeem(self.pairing, identity: self.requireIdentity()); try self.store.save(host); self.hosts = try self.store.hosts(); self.pairing = "" } }
    func discover() { Task { discovered = await LocalDiscovery.shared.candidates() } }
    func openURL(_ url: URL) {
        if url.scheme == "kada", url.host == "voice" {
            if let id = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "controlId" })?.value,
               let target = voice.context(for: id) { openNotice(target) }
            return
        }
        pairing = url.absoluteString
    }
    func openNotice(_ target: [String: String]) {
        if let id=target["computer"],let host=hosts.first(where:{$0.id==id}),let task=target["voiceTarget"],["chat","room"].contains(target["voiceKind"] ?? ""),task.range(of:"^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$",options:.regularExpression) != nil {choose(host);return}
        guard let id = target["computer"], let host = hosts.first(where: { $0.id == id }), let conversation = target["conversation"] else { return }
        let workflow=NativeWorkflowTarget.parse(conversation)
        guard !conversation.hasPrefix("workflow:")||workflow != nil else{problem="原流程通知身份不可用。";return}
        perform { self.appConnectionsOpen=false;self.workflowTarget=nil;self.workflowSchedulesOpen=false;await self.client?.close(); self.selected = host; self.session = [:]; self.client = PortalClient(host: host, identity: try self.requireIdentity(), relayFirst: self.relay); self.conversation = workflow==nil ? conversation:nil;self.view=[:];self.attachments=[];self.text = try self.store.draft(self.draftKey); try await self.refresh();if let workflow{guard self.session["pairingId"] as? String==workflow.pairingId,self.session["workflowRunners"] as? Bool==true else{throw PortalError("通知属于旧配对或原流程入口已撤回。")};self.workflowTarget=workflow};self.refreshTask?.cancel(); self.refreshTask = Task { [weak self] in while !Task.isCancelled { try? await Task.sleep(for: .seconds(2.5)); guard let self else { return }; if !self.busy && !self.organizationOpen && !self.sharedWorkOpen && !self.sharedLibraryOpen && !self.assistantSettingsOpen && !self.teamSettingsOpen && !self.projectSettingsOpen && !self.cloudDesktopsOpen && self.workflowTarget==nil && !self.workflowSchedulesOpen && !self.appConnectionsOpen { try? await self.refresh() } } } }
    }
    func choose(_ host: PortalHost) { perform {
        self.appConnectionsOpen=false;self.workflowTarget=nil;self.workflowSchedulesOpen=false
        await self.client?.close(); self.selected = host; self.session = [:]; self.conversation = nil; self.view = [:]; self.attachments = []
        self.client = PortalClient(host: host, identity: try self.requireIdentity(), relayFirst: self.relay)
        try await self.refresh(); self.refreshTask?.cancel()
        Task { await NativePush.registerAll() }
        self.refreshTask = Task { [weak self] in while !Task.isCancelled { try? await Task.sleep(for: .seconds(2.5)); guard let self else { return }; if !self.busy && !self.organizationOpen && !self.sharedWorkOpen && !self.sharedLibraryOpen && !self.assistantSettingsOpen && !self.teamSettingsOpen && !self.projectSettingsOpen && !self.cloudDesktopsOpen && self.workflowTarget==nil && !self.workflowSchedulesOpen && !self.appConnectionsOpen { do { try await self.refresh() } catch { self.problem = error.localizedDescription } } } }
    } }
    func disconnect() { appConnectionsOpen=false;workflowTarget=nil;workflowSchedulesOpen=false;refreshTask?.cancel(); refreshTask = nil; Task { await client?.close() }; client = nil; selected = nil; session = [:]; conversation = nil; view = [:] }
    func remove(_ host: PortalHost) { voice.stop(hostId: host.id); do { try store.remove(host.id); hosts = try store.hosts() } catch { problem = error.localizedDescription } }
    var canStartVoice: Bool { !busy && client != nil && session["realtimeVoice"] as? Bool == true }
    func startVoice() {
        guard let client, let task = session["assistantChatTaskId"] as? String, session["realtimeVoice"] as? Bool == true else { problem = "请先选择已授权的原具名助手。"; return }
        voice.start(client: client, taskId: task)
    }
    func refresh() async throws {
        guard let client else { return }; session = try await client.session(); conversations = try await client.conversations()
        approvals = (try await client.request("/remote/api/action-approvals") as? [[String: Any]]) ?? []
        if let conversation { view = try await client.history(conversation) }
    }
    func open(_ id: String) { conversation = id; view = [:]; attachments = []; do { text = try store.draft(draftKey) } catch { problem = error.localizedDescription }; perform { self.view = try await self.requireClient().history(id) } }
    func newConversation() { conversation = UUID().uuidString; text = ""; view = [:]; attachments = [] }
    var draftKey: String { (selected?.id ?? "") + ":" + (conversation ?? "") }
    func saveDraft() { do { try store.draft(draftKey, text: text) } catch { problem = error.localizedDescription } }
    func send() { perform {
        guard let conversation = self.conversation else { return }; let client = try self.requireClient()
        let text = self.text, attachments = self.attachments, key = self.draftKey
        let id = try self.store.requestID(key, text: text + attachments.joined()), task = self.view["task"] as? [String: Any]
        if task?["status"] as? String == "waiting_user", let question = task?["userQuestion"] as? [String: Any], let questionID = question["id"] as? String { try await client.answer(conversation, questionID: questionID, text: text, requestID: id) }
        else { try await client.send(conversation, text: text, requestID: id, attachments: attachments) }
        if self.conversation == conversation && self.text == text && self.attachments == attachments { self.text = ""; self.attachments = []; try self.store.draft(key, text: "") }; try await self.refresh()
    } }
    func confirm(_ brief: [String: Any], digest: String) { perform { guard let id = self.conversation, let revision = brief["revision"] as? Int else { return }; try await self.requireClient().confirm(id, revision: revision, digest: digest); try await self.refresh() } }
    func control(_ action: String, version: String) { perform { guard let conversation = self.conversation else { return }; try await self.requireClient().control(conversation, action: action, version: version); try await self.refresh() } }
    func answerChild(_ question: [String: Any]) { perform {
        guard let conversation = self.conversation, let child = question["childId"] as? Int, let id = question["questionId"] as? String else { throw PortalError("原子任务问题已变化。") }
        let text = self.text, key = self.draftKey, request = try self.store.requestID(key + ":child:" + id, text: text)
        try await self.requireClient().answerChild(conversation, childID: child, questionID: id, text: text, requestID: request)
        if self.text == text && self.conversation == conversation { self.text = ""; try self.store.draft(key, text: "") }; try await self.refresh()
    } }
    func decide(_ approval: [String: Any], decision: String) { perform {
        guard let taskID = approval["taskId"] as? String, let id = approval["approvalId"], let digest = approval["digest"] as? String else { throw PortalError("原审批身份不可用。") }
        _ = try await self.requireClient().request("/remote/api/action-approvals/\(taskID)/\(id)", method: "POST", value: ["decision": decision, "digest": digest]); try await self.refresh()
    } }
    func attach(_ url: URL) { perform { guard let conversation = self.conversation else { return }; let granted = url.startAccessingSecurityScopedResource(); defer { if granted { url.stopAccessingSecurityScopedResource() } }; let id = try await self.requireClient().upload(conversation, file: url); self.attachments.append(id) } }
    func download(_ artifact: [String: Any]) { perform { self.sharedFile = try await self.requireClient().download(artifact) } }
    private func requireIdentity() throws -> DeviceIdentity { guard let identity else { throw PortalError("本机身份不可用。") }; return identity }
    private func requireClient() throws -> PortalClient { guard let client else { throw PortalError("请先连接原电脑。") }; return client }
}

struct ContentView: View {
    @EnvironmentObject private var model: MobileModel
    @State private var choosingFile = false
    @State private var organizationModel: NativeOrganizationModel?
    @State private var sharedWorkModel: NativeSharedWorkModel?
    @State private var sharedLibraryModel: NativeSharedLibraryModel?
    @State private var assistantSettingsModel: NativeAssistantSettingsModel?
    @State private var teamSettingsModel: NativeTeamSettingsModel?
    @State private var projectSettingsModel: NativeProjectSettingsModel?
    @State private var cloudDesktopModel: NativeCloudDesktopModel?
    @State private var connectionSheet:NativeConnectionSheet?
    var body: some View {
        NavigationStack {
            VStack(spacing: 12) {
                if !model.problem.isEmpty { Text(model.problem).foregroundStyle(.red).padding(.horizontal).accessibilityLabel("操作失败：" + model.problem) }
                NativeVoiceControls(controller: model.voice, available: model.canStartVoice, source: model.organizationClient) { model.startVoice() }
                if model.selected == nil { computers }
                else if model.conversation == nil { conversations }
                else { chat }
                if model.busy { ProgressView().accessibilityLabel("正在处理") }
            }
            .navigationTitle(model.selected?.computer.name ?? "Kada")
            .toolbar { if model.selected != nil { ToolbarItem(placement: .topBarLeading) { Button("电脑") { model.disconnect() } }; ToolbarItemGroup(placement: .topBarTrailing) { Menu("管理"){if model.session["organizations"] as? Bool == true{Button("组织与项目"){openOrganizations()}};if model.session["sharedRooms"] as? Bool==true||model.session["workItems"] as? Bool==true{Button("团队与工作项"){openSharedWork()}};if ["sharedTemplates","templateInstalls","sharedPages"].contains(where:{model.session[$0] as? Bool==true}){Button("模板与页面"){openSharedLibrary()}};if model.session["appConnections"] as? Bool==true{Button("应用连接"){openConnections()}};if model.session["workflowSchedules"] as? Bool==true{Button("流程自动运行"){if !model.organizationOpen && !model.sharedWorkOpen && !model.sharedLibraryOpen && !model.assistantSettingsOpen && !model.teamSettingsOpen && !model.projectSettingsOpen && !model.cloudDesktopsOpen && model.workflowTarget==nil{model.workflowSchedulesOpen=true}}};if model.session["assistantSettings"] as? Bool==true{Button("助手设置"){openAssistantSettings()}};if model.session["teamSettings"] as? Bool==true{Button("团队设置"){openTeamSettings()}};if model.session["projectSettings"] as? Bool==true{Button("项目配置"){openProjectSettings()}};if ["cloudDesktops","cloudManagement","systemDesktops"].contains(where:{model.session[$0] as? Bool==true}){Button("电脑接管与管理"){openCloudDesktops()}}}.disabled(model.busy);Button("刷新") { model.perform { try await model.refresh() } }.disabled(model.busy) } } }
            .fileImporter(isPresented: $choosingFile, allowedContentTypes: [.data]) { result in if case let .success(url) = result { model.attach(url) } else if case let .failure(error) = result { model.problem = error.localizedDescription } }
            .sheet(item: Binding(get: { model.sharedFile.map(FileShare.init) }, set: { if $0 == nil { model.sharedFile = nil } })) { file in ShareSheet(file: file.url) }
            .sheet(item:$connectionSheet){original in NativeConnectionsView(source:original.source,pairingId:original.pairingId).onDisappear{model.appConnectionsOpen=false}}
            .onChange(of:model.selected?.id){_,id in if let original=connectionSheet,id != original.hostId{connectionSheet=nil;model.appConnectionsOpen=false}}
            .onChange(of:model.session["pairingId"] as? String){_,id in if let original=connectionSheet,id != original.pairingId{connectionSheet=nil;model.appConnectionsOpen=false}}
            .sheet(item:$model.workflowTarget){target in if let source=model.organizationClient{NavigationStack{NativeWorkflowRunnersView(source:source,pairingId:target.pairingId,initialTarget:target){model.workflowTarget=nil}.navigationTitle("原流程执行")}.id(target.id)}}
            .onChange(of:model.workflowTarget){_,target in if target != nil{connectionSheet=nil;model.appConnectionsOpen=false;closeOrganizations();closeSharedWork();closeSharedLibrary();closeAssistantSettings();closeTeamSettings();closeProjectSettings();closeCloudDesktops()}}
            .sheet(isPresented:$model.workflowSchedulesOpen){if let source=model.organizationClient,let pairing=model.session["pairingId"] as? String{NativeWorkflowEditorsView(source:source,pairingId:pairing,schedules:true).id((model.selected?.id ?? "")+":"+pairing)}}
            .onChange(of:model.session["pairingId"] as? String){_,id in if let target=model.workflowTarget,id != target.pairingId{model.workflowTarget=nil};if id==nil{model.workflowSchedulesOpen=false}}
            .sheet(isPresented:Binding(get:{organizationModel != nil},set:{if !$0 {closeOrganizations()}})) { if let original=organizationModel {NativeOrganizationsView(model:original)} }
            .onChange(of:model.selected?.id) { _,id in if let original=organizationModel,id != original.hostId {closeOrganizations()} }
            .onChange(of:model.session["pairingId"] as? String) { _,id in if let original=organizationModel,id != original.pairingId {closeOrganizations()} }
            .sheet(isPresented:Binding(get:{sharedWorkModel != nil},set:{if !$0{closeSharedWork()}})){if let original=sharedWorkModel{NativeSharedWorkView(model:original)}}
            .onChange(of:model.selected?.id){_,id in if let original=sharedWorkModel,id != original.hostId{closeSharedWork()}}
            .onChange(of:model.session["pairingId"] as? String){_,id in if let original=sharedWorkModel,id != original.pairingId{closeSharedWork()}}
            .sheet(isPresented:Binding(get:{sharedLibraryModel != nil},set:{if !$0{closeSharedLibrary()}})){if let original=sharedLibraryModel{NativeSharedLibraryView(model:original)}}
            .onChange(of:model.selected?.id){_,id in if let original=sharedLibraryModel,id != original.hostId{closeSharedLibrary()}}
            .onChange(of:model.session["pairingId"] as? String){_,id in if let original=sharedLibraryModel,id != original.pairingId{closeSharedLibrary()}}
            .sheet(isPresented:Binding(get:{assistantSettingsModel != nil},set:{if !$0{closeAssistantSettings()}})){if let original=assistantSettingsModel{NativeAssistantSettingsView(model:original)}}
            .onChange(of:model.selected?.id){_,id in if let original=assistantSettingsModel,id != original.hostId{closeAssistantSettings()}}
            .onChange(of:model.session["pairingId"] as? String){_,id in if let original=assistantSettingsModel,id != original.pairingId{closeAssistantSettings()}}
            .sheet(isPresented:Binding(get:{teamSettingsModel != nil},set:{if !$0{closeTeamSettings()}})){if let original=teamSettingsModel{NativeTeamSettingsView(model:original)}}
            .onChange(of:model.selected?.id){_,id in if let original=teamSettingsModel,id != original.hostId{closeTeamSettings()}}
            .onChange(of:model.session["pairingId"] as? String){_,id in if let original=teamSettingsModel,id != original.pairingId{closeTeamSettings()}}
            .sheet(isPresented:Binding(get:{projectSettingsModel != nil},set:{if !$0{closeProjectSettings()}})){if let original=projectSettingsModel{NativeProjectSettingsView(model:original)}}
            .onChange(of:model.selected?.id){_,id in if let original=projectSettingsModel,id != original.hostId{closeProjectSettings()}}
            .onChange(of:model.session["pairingId"] as? String){_,id in if let original=projectSettingsModel,id != original.pairingId{closeProjectSettings()}}
            .sheet(isPresented:Binding(get:{cloudDesktopModel != nil},set:{if !$0{closeCloudDesktops()}})){if let original=cloudDesktopModel{NativeCloudDesktopsView(model:original)}}
            .onChange(of:model.selected?.id){_,id in if let original=cloudDesktopModel,id != original.hostId{closeCloudDesktops()}}
            .onChange(of:model.session["pairingId"] as? String){_,id in if let original=cloudDesktopModel,id != original.pairingId{closeCloudDesktops()}}
        }
    }
    private func openOrganizations() { guard !model.busy,!model.organizationOpen,!model.sharedWorkOpen,!model.sharedLibraryOpen,!model.assistantSettingsOpen,!model.teamSettingsOpen,!model.projectSettingsOpen,!model.cloudDesktopsOpen,organizationModel == nil,let client=model.organizationClient,let pairing=model.session["pairingId"] as? String else {return};model.organizationOpen=true;organizationModel=NativeOrganizationModel(source:client,pairingId:pairing) }
    private func openConnections(){guard !model.busy,!model.organizationOpen,!model.sharedWorkOpen,!model.sharedLibraryOpen,!model.assistantSettingsOpen,!model.teamSettingsOpen,!model.projectSettingsOpen,!model.cloudDesktopsOpen,!model.workflowSchedulesOpen,model.workflowTarget==nil,connectionSheet==nil,let source=model.organizationClient,let host=model.selected?.id,let pairing=model.session["pairingId"] as? String else{return};model.appConnectionsOpen=true;connectionSheet=NativeConnectionSheet(source:source,hostId:host,pairingId:pairing)}
    private func closeOrganizations() {organizationModel?.stop();organizationModel=nil;model.organizationOpen=false}
    private func openSharedWork(){guard !model.busy,!model.organizationOpen,!model.sharedWorkOpen,!model.sharedLibraryOpen,!model.assistantSettingsOpen,!model.teamSettingsOpen,!model.projectSettingsOpen,!model.cloudDesktopsOpen,sharedWorkModel==nil,let client=model.organizationClient,let pairing=model.session["pairingId"] as? String else{return};model.sharedWorkOpen=true;sharedWorkModel=NativeSharedWorkModel(source:client,pairingId:pairing)}
    private func closeSharedWork(){sharedWorkModel?.stop();sharedWorkModel=nil;model.sharedWorkOpen=false}
    private func openSharedLibrary(){guard !model.busy,!model.organizationOpen,!model.sharedWorkOpen,!model.sharedLibraryOpen,!model.assistantSettingsOpen,!model.teamSettingsOpen,!model.projectSettingsOpen,!model.cloudDesktopsOpen,sharedLibraryModel==nil,let client=model.organizationClient,let pairing=model.session["pairingId"] as? String else{return};model.sharedLibraryOpen=true;sharedLibraryModel=NativeSharedLibraryModel(source:client,pairingId:pairing)}
    private func closeSharedLibrary(){sharedLibraryModel?.stop();sharedLibraryModel=nil;model.sharedLibraryOpen=false}
    private func openAssistantSettings(){guard !model.busy,!model.organizationOpen,!model.sharedWorkOpen,!model.sharedLibraryOpen,!model.assistantSettingsOpen,!model.teamSettingsOpen,!model.projectSettingsOpen,!model.cloudDesktopsOpen,assistantSettingsModel==nil,let client=model.organizationClient,let pairing=model.session["pairingId"] as? String else{return};model.assistantSettingsOpen=true;assistantSettingsModel=NativeAssistantSettingsModel(source:client,pairingId:pairing)}
    private func closeAssistantSettings(){assistantSettingsModel?.stop();assistantSettingsModel=nil;model.assistantSettingsOpen=false}
    private func openTeamSettings(){guard !model.busy,!model.organizationOpen,!model.sharedWorkOpen,!model.sharedLibraryOpen,!model.assistantSettingsOpen,!model.teamSettingsOpen,!model.projectSettingsOpen,!model.cloudDesktopsOpen,teamSettingsModel==nil,let client=model.organizationClient,let pairing=model.session["pairingId"] as? String else{return};model.teamSettingsOpen=true;teamSettingsModel=NativeTeamSettingsModel(source:client,pairingId:pairing)}
    private func closeTeamSettings(){teamSettingsModel?.stop();teamSettingsModel=nil;model.teamSettingsOpen=false}
    private func openProjectSettings(){guard !model.busy,!model.organizationOpen,!model.sharedWorkOpen,!model.sharedLibraryOpen,!model.assistantSettingsOpen,!model.teamSettingsOpen,!model.projectSettingsOpen,!model.cloudDesktopsOpen,projectSettingsModel==nil,let client=model.organizationClient,let pairing=model.session["pairingId"] as? String else{return};model.projectSettingsOpen=true;projectSettingsModel=NativeProjectSettingsModel(source:client,pairingId:pairing)}
    private func closeProjectSettings(){projectSettingsModel?.stop();projectSettingsModel=nil;model.projectSettingsOpen=false}
    private func openCloudDesktops(){guard !model.busy,!model.organizationOpen,!model.sharedWorkOpen,!model.sharedLibraryOpen,!model.assistantSettingsOpen,!model.teamSettingsOpen,!model.projectSettingsOpen,!model.cloudDesktopsOpen,cloudDesktopModel==nil,let client=model.organizationClient,let pairing=model.session["pairingId"] as? String else{return};model.cloudDesktopsOpen=true;cloudDesktopModel=NativeCloudDesktopModel(source:client,pairingId:pairing)}
    private func closeCloudDesktops(){cloudDesktopModel?.stop();cloudDesktopModel=nil;model.cloudDesktopsOpen=false}
    private var computers: some View {
        VStack {
            Text("选择执行电脑").font(.headline)
            Toggle("通过原电脑配置的中继连接", isOn: $model.relay).padding(.horizontal)
            Button("发现局域网电脑") { model.discover() }
            ForEach(model.discovered.keys.sorted(), id: \.self) { id in Text(id + " · " + (model.discovered[id] ?? []).joined(separator: ", ") + "（仍需原电脑配对链接）").font(.caption).padding(.horizontal) }
            List { ForEach(model.hosts) { host in VStack(alignment: .leading) { Button(host.computer.name) { model.choose(host) }.disabled(model.busy); Text(host.origin.absoluteString).font(.caption).foregroundStyle(.secondary) }.swipeActions { Button("移除本机配对", role: .destructive) { model.remove(host) } } } }
            TextField("粘贴原电脑的 kada://pair 链接", text: $model.pairing, axis: .vertical).textInputAutocapitalization(.never).autocorrectionDisabled().textFieldStyle(.roundedBorder).padding(.horizontal)
            Button("配对电脑") { model.pair() }.buttonStyle(.borderedProminent).disabled(model.pairing.isEmpty || model.busy)
            Button("开启后台提醒") { Task { do { let allowed = try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound]); if allowed { UIApplication.shared.registerForRemoteNotifications(); BackgroundUpdates.schedule() } } catch { model.problem = error.localizedDescription } } }.padding(.bottom)
        }
    }
    private var conversations: some View {
        List {
            Button("新对话") { model.newConversation() }
            if let task = model.session["assistantChatTaskId"] as? String { Button("原具名助手") { model.open("assistant:" + task) } }
            ForEach(Array(model.conversations.enumerated()), id: \.offset) { _, item in Button { if let id = item["conversationId"] as? String { model.open(id) } } label: { VStack(alignment: .leading) { Text(item["title"] as? String ?? "对话"); if let task = item["task"] as? [String: Any] { Text(task["status"] as? String ?? "").font(.caption) } } } }
            if !model.approvals.isEmpty { Section("待处理动作") { ForEach(Array(model.approvals.enumerated()), id: \.offset) { _, approval in approvalCard(approval) } } }
        }
    }
    private var chat: some View {
        let task = model.view["task"] as? [String: Any] ?? [:], messages = model.view["messages"] as? [[String: Any]] ?? []
        return VStack {
            HStack { Button("对话列表") { model.conversation = nil; model.view = [:] }; Spacer(); Text(task["status"] as? String ?? "新对话").font(.caption) }.padding(.horizontal)
            ScrollView { LazyVStack(alignment: .leading, spacing: 14) {
                ForEach(Array(messages.enumerated()), id: \.offset) { _, item in VStack(alignment: .leading) { Text(item["role"] as? String == "user" ? "你" : "助手").font(.caption).foregroundStyle(.secondary); Text(item["text"] as? String ?? "").textSelection(.enabled) }.frame(maxWidth: .infinity, alignment: .leading).padding(12).background(.thinMaterial, in: RoundedRectangle(cornerRadius: 12)) }
                if let brief = task["brief"] as? [String: Any], let digest = task["briefDigest"] as? String { VStack(alignment: .leading) { Text("任务确认").font(.headline); Text(brief["outcome"] as? String ?? ""); Text(String(data: (try? JSONSerialization.data(withJSONObject: brief, options: [.prettyPrinted, .sortedKeys])) ?? Data(), encoding: .utf8) ?? "").font(.caption).textSelection(.enabled); Button("确认本次任务") { model.confirm(brief, digest: digest) }.disabled(model.busy) }.padding() }
                ForEach(Array((task["childQuestions"] as? [[String: Any]] ?? []).enumerated()), id: \.offset) { _, question in VStack(alignment: .leading) { Text(question["text"] as? String ?? ""); Button("将输入框内容答复给此子任务") { model.answerChild(question) }.disabled(model.busy || model.text.isEmpty) }.padding() }
                if let delivery = task["delivery"] as? [String: Any], let files = delivery["artifacts"] as? [[String: Any]] { ForEach(Array(files.enumerated()), id: \.offset) { _, item in Button("下载 / 分享 " + (item["name"] as? String ?? "文件")) { model.download(item) }.disabled(model.busy) } }
                ForEach(Array(model.approvals.enumerated()), id: \.offset) { _, approval in approvalCard(approval) }
            }.padding(.horizontal) }
            if let question = task["question"] as? String { Text(question).padding(.horizontal) }
            if let conversation = model.conversation, !conversation.hasPrefix("assistant:"), let version = task["controlVersion"] as? String { HStack { ForEach(task["controls"] as? [String] ?? [], id: \.self) { action in Button(["pause": "暂停", "continue": "继续", "cancel": "取消任务"][action] ?? action) { model.control(action, version: version) }.disabled(model.busy) } } }
            if !model.attachments.isEmpty { Text("已附加 \(model.attachments.count) 个文件").font(.caption) }
            TextField("消息或原问题答复", text: $model.text, axis: .vertical).lineLimit(1...5).textFieldStyle(.roundedBorder).padding(.horizontal).onChange(of: model.text) { _, _ in model.saveDraft() }
            HStack { Button("附件") { choosingFile = true }.disabled(model.busy || model.attachments.count >= 4); Spacer(); Button("发送") { model.send() }.buttonStyle(.borderedProminent).disabled(model.busy || model.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && model.attachments.isEmpty) }.padding([.horizontal, .bottom])
        }
    }
    private func approvalCard(_ item: [String: Any]) -> some View { VStack(alignment: .leading) { Text(item["tool"] as? String ?? "应用动作").font(.headline); Text(item["argumentsPreview"] as? String ?? "请核对原审批参数").font(.caption).textSelection(.enabled); HStack { Button("允许本次") { model.decide(item, decision: "allow") }; Button("拒绝", role: .destructive) { model.decide(item, decision: "deny") } }.disabled(model.busy) }.padding() }
}
private struct FileShare: Identifiable { let url: URL; var id: URL { url }; init(_ url: URL) { self.url = url } }
private struct NativeConnectionSheet:Identifiable{let source:PortalClient;let hostId:String;let pairingId:String;var id:String{hostId+":"+pairingId}}
private struct ShareSheet: UIViewControllerRepresentable { let file: URL; func makeUIViewController(context: Context) -> UIActivityViewController { UIActivityViewController(activityItems: [file], applicationActivities: nil) }; func updateUIViewController(_ controller: UIActivityViewController, context: Context) {} }
