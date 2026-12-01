import SwiftUI
import SafariServices
import KadaKit

// Native OpenMaus package selection and Rakazo page review on the original Codync paired client.
// Fixed sources/licenses: third_party/OpenMausBot/SHARE-SOURCES.json; third_party/Rakazo/SAVED-PAGE-SOURCES.json.
typealias NativeLibraryRecord=[String:Any]
private func libraryText(_ value:NativeLibraryRecord,_ key:String)->String{if let text=value[key] as? String{return text};if let number=value[key] as? NSNumber{return number.stringValue};return ""}
private func libraryYes(_ value:NativeLibraryRecord,_ key:String)->Bool{value[key] as? Bool==true}
private func libraryRows(_ value:NativeLibraryRecord,_ key:String)->[NativeLibraryRecord]{value[key] as? [NativeLibraryRecord] ?? []}
private func libraryNumber(_ value:NativeLibraryRecord,_ key:String)throws->Int{guard let number=value[key] as? Int,number>=0 else{throw PortalError("原页面版本不可用。")};return number}
private let libraryNames=["agents":"助手","skills":"Skills","playbooks":"操作手册","rooms":"团队","routines":"例行任务","connections":"应用连接","presets":"助手预设"]
private let installStatuses=["pending":"等待主人审批","approved":"已批准，等待宿主安装","installed":"已安装","declined":"已拒绝","cancelled":"已撤回"]
private let libraryCommands=["template-install":"申请安装模板","template-cancel":"撤回安装申请","page-comment":"添加页面评论","page-resolve":"更新评论处理状态","page-data":"保存页面数据"]
private func libraryJSON(_ value:Any)throws->String{String(decoding:try JSONSerialization.data(withJSONObject:value,options:[.fragmentsAllowed,.sortedKeys,.withoutEscapingSlashes]),as:UTF8.self)}
struct NativeLibraryEdit:Identifiable{
    let kind:String;let resourceId:String;let snapshot:NativeLibraryRecord;var fields:NativeLibraryRecord
    var id:String{kind+":"+resourceId}
    func body()throws->NativeLibraryRecord{
        if kind=="template-install"{guard let digest=snapshot["digest"],let selection=fields["selection"] else{throw PortalError("原模板选择不可用。")};return ["digest":digest,"selection":selection]}
        if kind=="page-data"{guard let raw=fields["dataText"] as? String,let revision=snapshot["revision"],let version=snapshot["version"],let generation=snapshot["generation"] else{throw PortalError("原页面数据草稿不可用。")};return ["revision":revision,"version":version,"generation":generation,"value":try JSONSerialization.jsonObject(with:Data(raw.utf8),options:[.fragmentsAllowed])]}
        guard let version=snapshot["currentVersion"] else{throw PortalError("原评论版本不可用。")};var result:NativeLibraryRecord=["version":version,"section":libraryText(fields,"section").trimmingCharacters(in:.whitespacesAndNewlines),"body":libraryText(fields,"body").trimmingCharacters(in:.whitespacesAndNewlines)];let occurrence=libraryText(fields,"occurrence");if !occurrence.isEmpty{guard let number=Int(occurrence) else{throw PortalError("填写 0–79 的同名段落位置，或留空。")};result["sectionOccurrence"]=number};return result
    }
    func matches(_ command:SharedLibraryCommand)throws->Bool{
        guard kind==command.kind,resourceId==command.resourceId else{return false};let input=try command.body()
        if kind=="page-data",input["mode"] as? String=="merge"{let local=try JSONSerialization.jsonObject(with:Data(libraryText(fields,"dataText").utf8),options:[.fragmentsAllowed]);return try PageDataMerge.matchesDraft(body:input,snapshot:snapshot,local:local,choices:fields["mergeChoices"] as? [[String:String]] ?? [])}
        return try libraryJSON(body())==libraryJSON(input.filter{$0.key != "requestId"})
    }
}

@MainActor final class NativeSharedLibraryModel:ObservableObject{
    let source:PortalClient;let pairingId:String;var hostId:String{source.host.id}
    @Published private(set) var category=""
    @Published private(set) var capabilities:NativeLibraryRecord=[:]
    @Published private(set) var directory:[NativeLibraryRecord]=[]
    @Published private(set) var selected:String?
    @Published private(set) var value:NativeLibraryRecord?
    @Published private(set) var comments:[NativeLibraryRecord]=[]
    @Published private(set) var data:NativeLibraryRecord?
    @Published var pageVersion:Int?
    @Published private(set) var busy=false
    @Published private(set) var pending:SharedLibraryCommand?
    @Published private(set) var journalReady=true
    @Published var problem=""
    @Published private(set) var notice=""
    @Published var editor:NativeLibraryEdit?
    @Published var pageSource:String?
    @Published private(set) var preview:NativeLibraryRecord?
    @Published var browserURL:URL?
    @Published private(set) var mergePlan:NativeLibraryRecord?
    private var mergeInput:NativeLibraryRecord?;private var mergeText=""
    var foreground=true;var deciding=false
    private var active=true;private var client:PortalClient?;private var work:Task<Void,Never>?;private var poll:Task<Void,Never>?
    private let store=DeviceStore();private let key:String
    init(source:PortalClient,pairingId:String){self.source=source;self.pairingId=pairingId;key="shared-library:\(source.host.id):\(source.host.accountId):\(source.host.deviceId):\(pairingId)";do{let raw=try store.draft(key);if !raw.isEmpty{let original=try JSONDecoder().decode(SharedLibraryCommand.self,from:Data(raw.utf8));try original.validate();pending=original}}catch{journalReady=false;problem="原模板/页面待续记录不可读，保留记录并停止新写入。"}}
    var editable:Bool{active && !busy && journalReady && pending==nil}
    var mergeReady:Bool{mergePlan != nil&&mergeInput != nil&&editor.map{libraryText($0.fields,"dataText")==mergeText}==true}
    private func original()throws->PortalClient{guard let client else{throw PortalError("原电脑连接不可用。")};return client}
    func launch(_ action:@escaping @MainActor ()async throws->Void){guard active,!busy else{return};busy=true;problem=journalReady ? "":"原待续记录不可用，停止新写入。";work=Task{do{try await action()}catch is CancellationError{}catch{if active{problem=error.localizedDescription;if let status=(error as? PortalError)?.status,[401,403,404].contains(status){value=nil;comments=[];data=nil;pageSource=nil;preview=nil;browserURL=nil}}};if active{busy=false}}}
    func attempt(_ action:()throws->Void){do{try action()}catch{problem=error.localizedDescription}}
    private func session()async throws->NativeLibraryRecord{let result=try await original().session();guard result["pairingId"] as? String==pairingId,result["accountId"] as? String==source.host.accountId,result["deviceId"] as? String==source.host.deviceId else{throw PortalError("原配对已变化，不向新身份续办。")};return result}
    func start(){guard client==nil else{return};launch{let fork=await self.source.fork();guard self.active else{await fork.close();return};self.client=fork;try await self.load();self.poll=Task{[weak self] in while !Task.isCancelled{do{try await Task.sleep(for:.seconds(3.5))}catch{return};guard let self,self.active else{return};if self.foreground && !self.busy && self.editor==nil && !self.deciding{self.refresh()}}}}}
    private var prefix:String{category=="templates" ? "/remote/api/shared-templates":category=="requests" ? "/remote/api/template-install-requests":"/remote/api/shared-pages"}
    func load()async throws{
        let current=try await session();guard active else{return};capabilities=current
        if category.isEmpty{category=libraryYes(current,"sharedTemplates") ? "templates":libraryYes(current,"templateInstalls") ? "requests":"pages"}
        let path=prefix;guard let rows=try await original().request(path) as? [NativeLibraryRecord] else{throw PortalError("原目录格式不可用。")};guard active else{return};directory=rows
        guard let id=selected else{return};guard let detail=try await original().request(path+"/"+id) as? NativeLibraryRecord else{throw PortalError("原共享内容格式不可用。")}
        var review:[NativeLibraryRecord]=[],saved:NativeLibraryRecord?
        if category=="pages"{guard let result=try await original().request(path+"/"+id+"/comments") as? NativeLibraryRecord,let items=result["items"] as? [NativeLibraryRecord] else{throw PortalError("原审阅列表格式不可用。")};review=items;if libraryYes(detail,"dataEnabled"){guard let result=try await original().request(path+"/"+id+"/data") as? NativeLibraryRecord else{throw PortalError("原页面数据格式不可用。")};saved=result}}
        guard active,selected==id else{return};value=detail;comments=review;data=saved;if category=="pages",pageVersion==nil{pageVersion=try libraryNumber(detail,"currentVersion")}
    }
    func refresh(){launch{try await self.load()}}
    func choose(_ category:String){guard !busy else{return};self.category=category;directoryView();refresh()}
    func directoryView(){guard !busy else{return};selected=nil;value=nil;comments=[];data=nil;pageVersion=nil;preview=nil}
    func open(_ id:String){guard !busy else{return};let pattern=category=="templates" ? "[a-z0-9][a-z0-9-]{0,47}":category=="requests" ? "[a-f0-9]{64}":"[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}";guard id.range(of:"^(?:"+pattern+")$",options:.regularExpression) != nil else{problem="原资源身份不可用。";return};directoryView();selected=id;refresh()}
    private func draftKey(_ kind:String,_ id:String)->String{key+":editor:"+kind+":"+id}
    func edit(_ kind:String,snapshot:NativeLibraryRecord){attempt{guard editable,let id=selected else{throw PortalError("先处理原请求。")};mergePlan=nil;mergeInput=nil;mergeText="";let raw=try store.draft(draftKey(kind,id));if !raw.isEmpty{guard let draft=try JSONSerialization.jsonObject(with:Data(raw.utf8)) as? NativeLibraryRecord,draft["kind"] as? String==kind,draft["resourceId"] as? String==id,let source=draft["snapshot"] as? NativeLibraryRecord,let fields=draft["fields"] as? NativeLibraryRecord else{throw PortalError("原草稿不可读，保留原记录。")};editor=NativeLibraryEdit(kind:kind,resourceId:id,snapshot:source,fields:fields);return}
        let fields:NativeLibraryRecord;var frozen:NativeLibraryRecord=[:]
        if kind=="template-install"{fields=["selection":Dictionary(uniqueKeysWithValues:SharedLibraryCommand.components.map{($0,[String]())})];for field in ["digest","release"]{frozen[field]=snapshot[field]};for component in SharedLibraryCommand.components{frozen[component]=libraryRows(snapshot,component).map{$0.filter{["key","name","label"].contains($0.key)}}}}
        else if kind=="page-data"{guard let value=snapshot["value"] else{throw PortalError("原数据不可用。")};fields=["dataText":try libraryJSON(value)];for field in ["revision","version","generation","value","baseToken"]{frozen[field]=snapshot[field]}}
        else{fields=["section":"","body":"","occurrence":""];frozen["currentVersion"]=snapshot["currentVersion"]}
        editor=NativeLibraryEdit(kind:kind,resourceId:id,snapshot:frozen,fields:fields)}}
    func updateField(_ name:String,value:Any){attempt{guard editable,var edit=editor else{return};edit.fields[name]=value;try store.draft(draftKey(edit.kind,edit.resourceId),text:libraryJSON(["kind":edit.kind,"resourceId":edit.resourceId,"snapshot":edit.snapshot,"fields":edit.fields]));editor=edit;mergePlan=nil;mergeInput=nil}}
    func previewMerge(){attempt{guard editable,let edit=editor,edit.kind=="page-data",selected==edit.resourceId else{throw PortalError("原数据草稿目标已变化。")};let text=libraryText(edit.fields,"dataText"),local=try JSONSerialization.jsonObject(with:Data(text.utf8),options:[.fragmentsAllowed]),input=try PageDataMerge.previewInput(snapshot:edit.snapshot,local:local,choices:edit.fields["mergeChoices"] as? [[String:String]] ?? []),fingerprint=try libraryJSON(["snapshot":edit.snapshot,"fields":edit.fields]);launch{_=try await self.session();try Task.checkCancellation();guard let plan=try await self.original().request("/remote/api/shared-pages/\(edit.resourceId)/data",method:"POST",value:input) as? NativeLibraryRecord else{throw PortalError("原合并预览格式不可用。")};try PageDataMerge.validatePreview(input:input,plan:plan);guard self.active,self.selected==edit.resourceId,let current=self.editor,try libraryJSON(["snapshot":current.snapshot,"fields":current.fields])==fingerprint else{return};self.mergeText=text;self.mergeInput=input;self.mergePlan=plan;self.notice="合并预览只读；核对完整结果后明确保存。"}}}
    func chooseMerge(path:String,choice:String){attempt{guard editable,let edit=editor,edit.kind=="page-data",["local","remote"].contains(choice),let plan=mergePlan,libraryRows(plan,"conflicts").contains(where:{libraryText($0,"path")==path}) else{throw PortalError("原冲突路径不可用。")};var rows=edit.fields["mergeChoices"] as? [[String:String]] ?? [];rows.removeAll{$0["path"]==path};rows.append(["path":path,"choose":choice]);updateField("mergeChoices",value:rows);mergePlan=plan;notice="已更改冲突选择，请再次预览完整合并。"}}
    func resetMergeChoices(){guard editable else{return};updateField("mergeChoices",value:[[String:String]]());notice="已清除本次冲突选择，原草稿和基准保留；请重新预览。"}
    func commitMerge(){attempt{guard editable,mergeReady,let edit=editor,edit.kind=="page-data",let input=mergeInput,let plan=mergePlan else{throw PortalError("草稿或选择已变化，重新预览后再保存。")};submit(try command("page-data",id:edit.resourceId,fields:PageDataMerge.commitFields(input:input,plan:plan)))}}
    func command(_ kind:String,id:String,fields:NativeLibraryRecord,commentId:String?=nil)throws->SharedLibraryCommand{guard editable,selected==id else{throw PortalError("原资源已变化，重新选择后再提交。")};let request=try store.requestID(key+":intent:\(kind):\(id):\(commentId ?? "")",text:libraryJSON(fields));var body=fields;body["requestId"]=request;return try SharedLibraryCommand(host:source.host,pairingId:pairingId,kind:kind,resourceId:id,requestId:request,body:body,commentId:commentId)}
    private func record(_ command:SharedLibraryCommand)throws{guard journalReady else{throw PortalError("原待续记录不可用。")};try store.draft(key,text:String(decoding:JSONEncoder().encode(command),as:UTF8.self));pending=command}
    private func clear(_ command:SharedLibraryCommand)throws{try store.draft(key+":last",text:String(decoding:JSONEncoder().encode(command),as:UTF8.self));try store.draft(key,text:"");pending=nil}
    private func finish(_ command:SharedLibraryCommand)throws{
        try store.finishRequestID(key+":intent:\(command.kind):\(command.resourceId):\(command.commentId ?? "")",requestId:command.requestId)
        let draft=draftKey(command.kind,command.resourceId),raw=try store.draft(draft)
        if !raw.isEmpty{guard let saved=try JSONSerialization.jsonObject(with:Data(raw.utf8)) as? NativeLibraryRecord,let snapshot=saved["snapshot"] as? NativeLibraryRecord,let input=saved["fields"] as? NativeLibraryRecord,saved["kind"] as? String==command.kind,saved["resourceId"] as? String==command.resourceId else{throw PortalError("原草稿不可读，保留已受理请求。")};let old=NativeLibraryEdit(kind:command.kind,resourceId:command.resourceId,snapshot:snapshot,fields:input);if try old.matches(command){try store.draft(draft,text:"")}}
        if let edit=editor,try edit.matches(command){editor=nil};mergePlan=nil;mergeInput=nil
        try clear(command);notice=command.kind=="template-install" ? "原安装请求已记录，依赖组件以主人看到的完整计划为准。":"已确认原请求记录。"
    }
    private func receipt(_ command:SharedLibraryCommand)async throws->NativeLibraryRecord?{
        if command.kind=="template-install"{guard let rows=try await original().request(command.receiptPath) as? [NativeLibraryRecord] else{throw PortalError("原安装请求目录不可读。")};guard let row=rows.first(where:{$0["requestId"] as? String==command.requestId}) else{return nil};guard try command.accepts(row) else{throw PortalError("原安装请求内容不匹配。")};return row}
        if command.kind=="template-cancel"{guard let row=try await original().request(command.receiptPath) as? NativeLibraryRecord else{throw PortalError("原安装请求不可读。")};return try command.accepts(row) ? row:nil}
        guard let row=try await original().request(command.receiptPath,method:"POST",value:try command.query()) as? NativeLibraryRecord,command.matchesReceipt(row) else{throw PortalError("原页面回执身份不匹配。")};if row["result"] is NSNull{return nil};guard try command.acceptsReceipt(row) else{throw PortalError("原页面回执不匹配。")};return row
    }
    func submit(_ command:SharedLibraryCommand){launch{if let pending=self.pending{guard pending==command else{throw PortalError("先处理原待续请求。")}};guard command.belongs(host:self.source.host,session:try await self.session()) else{throw PortalError("原电脑或配对已变化。")};try Task.checkCancellation();try self.record(command);try Task.checkCancellation()
        do{let result=try await self.original().request(try command.path(),method:"POST",value:try command.body());guard try command.accepts(result) else{throw PortalError("原响应不匹配，结果待确认。")}}
        catch let error as PortalError{if let status=error.status,(400..<500).contains(status),![408,429].contains(status){if try await self.receipt(command)==nil{try self.clear(command);throw error}}else{throw error}}
        guard self.active else{return};try self.finish(command);try await self.load()
    }}
    func saveEditor(){attempt{guard let edit=editor else{return};submit(try command(edit.kind,id:edit.resourceId,fields:edit.body()))}}
    func readReceipt(){guard let command=pending else{return};launch{guard command.belongs(host:self.source.host,session:try await self.session()) else{throw PortalError("只能查询原配对的请求。")};let result=try await self.receipt(command);guard self.active else{return};if result==nil{self.notice="尚未找到匹配的原记录，保留原请求供核对或明确续办。"}else{try self.finish(command);try await self.load()}}}
    func stopWaiting(){guard !busy,let command=pending else{return};attempt{try clear(command);notice="仅结束本机等待；宿主原请求和未发送草稿保留。"}}
    func selectVersion(_ version:Int){guard !busy else{return};pageVersion=version;preview=nil}
    func issuePreview(){guard let id=selected,let version=pageVersion else{return};launch{_=try await self.session();guard let row=try await self.original().request("/remote/api/shared-pages/\(id)/preview",method:"POST",value:["version":version]) as? NativeLibraryRecord,let url=row["url"] as? String,let expires=row["expiresAt"] as? Double else{throw PortalError("原页面预览不可用。")};_=try SharedLibraryCommand.preview(host:self.source.host,url:url,expiresAt:expires);if self.active,self.selected==id,self.pageVersion==version{self.preview=row}}}
    func openPreview(){attempt{guard let row=preview,let url=row["url"] as? String,let expires=row["expiresAt"] as? Double else{throw PortalError("先生成所选版本的预览。")};browserURL=try SharedLibraryCommand.preview(host:source.host,url:url,expiresAt:expires)}}
    func readSource(){guard let id=selected,let version=pageVersion else{return};launch{_=try await self.session();guard let row=try await self.original().request("/remote/api/shared-pages/\(id)/source?version=\(version)") as? NativeLibraryRecord,row["id"] as? String==id,row["version"] as? Int==version,let source=row["source"] as? String else{throw PortalError("原页面源码不可用。")};if self.active,self.selected==id,self.pageVersion==version{self.pageSource=source}}}
    func stop(){active=false;work?.cancel();poll?.cancel();let original=client;client=nil;Task{await original?.close()}}
}

struct NativeSharedLibraryView:View{
    @ObservedObject var model:NativeSharedLibraryModel
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
    @State private var decision:SharedLibraryCommand?
    var body:some View{NavigationStack{VStack(spacing:8){
        HStack{ForEach(["templates","requests","pages"],id:\.self){kind in let flag=["templates":"sharedTemplates","requests":"templateInstalls","pages":"sharedPages"][kind]!;if libraryYes(model.capabilities,flag){Button(["templates":"模板","requests":"安装请求","pages":"页面"][kind]!){model.choose(kind)}.disabled(model.busy)}}}.padding(.horizontal)
        if !model.problem.isEmpty{Text(model.problem).foregroundStyle(.red).padding(.horizontal)};if !model.notice.isEmpty{Text(model.notice).font(.caption).padding(.horizontal)}
        List{
            if let pending=model.pending{Section("原请求待确认"){Text(libraryCommands[pending.kind] ?? "原请求");Text(pending.requestId).font(.caption).textSelection(.enabled);Button("读取原记录"){model.readReceipt()};Button("续办原请求"){model.submit(pending)};Button("仅结束本机等待"){model.stopWaiting()}}.disabled(model.busy)}
            if let value=model.value,model.selected != nil{Section{Button("返回目录"){model.directoryView()}.disabled(model.busy);Text(libraryText(value,model.category=="pages" ? "title":"name")).font(.headline)};if model.category=="templates"{template(value)}else if model.category=="requests"{installation(value)}else{page(value)}}else{
                ForEach(Array(model.directory.enumerated()),id:\.offset){_,row in Button{model.open(libraryText(row,model.category=="templates" ? "slug":"id"))}label:{VStack(alignment:.leading){Text(libraryText(row,model.category=="pages" ? "title":"name"));if model.category=="requests"{Text(installStatuses[libraryText(row,"status")] ?? libraryText(row,"status")).font(.caption)};if model.category=="templates"{Text(libraryText(row,"tagline")).font(.caption);NativeTemplateAppearanceSummary(template:row)}}}.disabled(model.busy)};if model.directory.isEmpty{Text(model.busy ? "正在读取获授权的目录…":"当前原配对没有可见资源。")}
            }
        }
        if model.busy{ProgressView().accessibilityLabel("正在处理原模板或页面请求")}
    }.navigationTitle("模板与页面").toolbar{ToolbarItem(placement:.cancellationAction){Button("原电脑"){dismiss()}};ToolbarItem(placement:.primaryAction){Button("刷新"){model.refresh()}.disabled(model.busy)}}
        .onAppear{model.foreground=phase == .active;model.start()}.onChange(of:phase){_,value in model.foreground=value == .active}
        .sheet(item:$model.editor){_ in NativeLibraryEditor(model:model)}
        .sheet(isPresented:Binding(get:{model.pageSource != nil},set:{if !$0{model.pageSource=nil}})){NavigationStack{ScrollView{Text(model.pageSource ?? "").font(.system(.caption,design:.monospaced)).textSelection(.enabled).padding()}.navigationTitle("获授权的原源码").toolbar{Button("返回"){model.pageSource=nil}}}}
        .sheet(isPresented:Binding(get:{model.browserURL != nil},set:{if !$0{model.browserURL=nil}})){if let url=model.browserURL{NativeLibraryPreview(url:url)}}
        .onChange(of:decision != nil){_,value in model.deciding=value}
        .confirmationDialog("提交此原修订的操作",isPresented:Binding(get:{decision != nil},set:{if !$0{decision=nil}})){if let command=decision{Button(command.kind=="template-cancel" ? "撤回原安装请求":"确认更新此评论"){model.submit(command);decision=nil};Button("返回",role:.cancel){decision=nil}}}
    }}
    @ViewBuilder private func template(_ value:NativeLibraryRecord)->some View{
        Section{Text(libraryText(value,"summary"));Text("版本 "+libraryText(value,"release")+" · "+libraryText(value,"license")).font(.caption);Text("来源摘要："+libraryText(value,"digest")).font(.caption).textSelection(.enabled);if libraryYes(value,"canRequestInstall"),libraryYes(model.capabilities,"templateInstalls"){Button("选择组件，请求主人安装"){model.edit("template-install",snapshot:value)}.disabled(!model.editable)}}
        ForEach(SharedLibraryCommand.components,id:\.self){kind in let rows=libraryRows(value,kind);if !rows.isEmpty{Section(libraryNames[kind]!){ForEach(Array(rows.enumerated()),id:\.offset){_,row in let name=libraryText(row,"name").isEmpty ? libraryText(row,"label"):libraryText(row,"name");VStack(alignment:.leading,spacing:6){Text(name+" · "+libraryText(row,kind=="skills" ? "name":"key"));if kind=="agents"||kind=="presets"{NativeTemplateAppearance(template:value,kind:kind,key:libraryText(row,"key"),name:name)}}}}}}
    }
    @ViewBuilder private func installation(_ value:NativeLibraryRecord)->some View{
        Section{Text(installStatuses[libraryText(value,"status")] ?? libraryText(value,"status"));Text("模板 "+libraryText(value,"slug")+" · "+libraryText(value,"release"));Text(libraryText(value,"error"));Text("安装请求只提交意图；凭据、模型和工具权限由主人逐项处理。").font(.caption);if libraryText(value,"status")=="pending"{Button("撤回此原安装请求"){model.attempt{decision=try model.command("template-cancel",id:libraryText(value,"id"),fields:["revision":try libraryNumber(value,"revision")])}}.disabled(!model.editable)}}
        if let selection=value["selection"] as? [String:[String]]{Section("完整请求组件"){ForEach(SharedLibraryCommand.components,id:\.self){kind in Text(libraryNames[kind]!+"："+(selection[kind] ?? []).joined(separator:", "))}}}
    }
    @ViewBuilder private func page(_ value:NativeLibraryRecord)->some View{
        Section("页面版本"){
            Picker("所选原版本",selection:Binding(get:{model.pageVersion ?? 0},set:{model.selectVersion($0)})){ForEach(Array(libraryRows(value,"versions").enumerated()),id:\.offset){_,row in if let version=row["version"] as? Int{Text("v\(version)").tag(version)}}}.disabled(model.busy)
            Button("生成所选版本预览"){model.issuePreview()}.disabled(model.busy);if model.preview != nil{Button("打开刚生成的隔离预览"){model.openPreview()}};if libraryYes(value,"canReadSource"){Button("查看原源码"){model.readSource()}.disabled(model.busy)}
            Text("交互预览需手机浏览器能连接原电脑的 HTTPS 地址；原生评论与数据继续使用所选直连/中继。").font(.caption)
            if libraryYes(value,"canComment"){Button("评论当前版本"){model.edit("page-comment",snapshot:value)}.disabled(!model.editable||model.pageVersion != value["currentVersion"] as? Int)}
        }
        Section("审阅评论"){ForEach(Array(model.comments.enumerated()),id:\.offset){_,comment in VStack(alignment:.leading,spacing:8){Text("v"+libraryText(comment,"version")+" · "+libraryText(comment,"section")+" · "+libraryText(comment,"author")).font(.caption);Text(libraryText(comment,"body")).textSelection(.enabled);let resolved = !(comment["resolvedAt"] is NSNull);if libraryYes(comment,"canResolve"),libraryYes(value,"canComment"){Button(resolved ? "重新打开此评论":"标记此评论已处理"){model.attempt{decision=try model.command("page-resolve",id:libraryText(value,"id"),fields:["revision":try libraryNumber(comment,"revision"),"resolved":!resolved],commentId:libraryText(comment,"id"))}}.disabled(!model.editable)}}}}
        if let data=model.data{Section("页面数据 · 修订 "+libraryText(data,"revision")){Text((try? libraryJSON(data["value"] ?? NSNull())) ?? "数据无法显示，请刷新。").font(.system(.caption,design:.monospaced)).textSelection(.enabled);if libraryYes(value,"canEditData"){Button("编辑原数据修订"){model.edit("page-data",snapshot:data)}.disabled(!model.editable)}}}
    }
}

private struct NativeLibraryEditor:View{
    @ObservedObject var model:NativeSharedLibraryModel
    @Environment(\.dismiss) private var dismiss
    private func field(_ name:String)->Binding<String>{Binding(get:{model.editor.map{libraryText($0.fields,name)} ?? ""},set:{model.updateField(name,value:$0)})}
    var body:some View{NavigationStack{Form{if !model.problem.isEmpty{Text(model.problem).foregroundStyle(.red)};if let edit=model.editor{
        Section{Text("原版本："+libraryText(edit.snapshot,edit.kind=="template-install" ? "release":edit.kind=="page-data" ? "version":"currentVersion")+(edit.kind=="page-data" ? " · 数据修订 "+libraryText(edit.snapshot,"revision"):"")).font(.caption)}
        if edit.kind=="template-install"{Section{Text("所需依赖会由宿主展开，主人审批完整安装计划；例行任务暂停、应用连接关闭。").font(.caption)};ForEach(SharedLibraryCommand.components,id:\.self){kind in let rows=libraryRows(edit.snapshot,kind);if !rows.isEmpty{Section(libraryNames[kind]!){ForEach(Array(rows.enumerated()),id:\.offset){_,row in let key=libraryText(row,kind=="skills" ? "name":"key");Toggle((libraryText(row,"name").isEmpty ? libraryText(row,"label"):libraryText(row,"name"))+" · "+key,isOn:Binding(get:{((model.editor?.fields["selection"] as? [String:[String]])?[kind] ?? []).contains(key)},set:{selected in var selection=model.editor?.fields["selection"] as? [String:[String]] ?? [:];var keys=selection[kind] ?? [];if selected{if !keys.contains(key){keys.append(key)}}else{keys.removeAll{$0==key}};selection[kind]=keys.sorted();model.updateField("selection",value:selection)})).disabled(!model.editable)}}}}}
        else if edit.kind=="page-data"{Section{Text("保存原版本、数据代次与修订；冲突后保留草稿，不自动覆盖。").font(.caption);TextEditor(text:field("dataText")).frame(minHeight:240).font(.system(.body,design:.monospaced)).accessibilityLabel("JSON 页面数据").disabled(!model.editable)};NativeLibraryMergeControls(model:model,edit:edit)}
        else{Section{TextField("段落名称",text:field("section"));TextField("同名段落位置（0–79，可留空）",text:field("occurrence")).keyboardType(.numberPad);TextField("评论",text:field("body"),axis:.vertical).lineLimit(3...12)}.disabled(!model.editable)}
    }}.navigationTitle("编辑原模板或页面").toolbar{ToolbarItem(placement:.cancellationAction){Button("返回，保留草稿"){dismiss()}.disabled(model.busy)};ToolbarItem(placement:.confirmationAction){Button("提交原请求"){model.saveEditor()}.disabled(!model.editable)}}}}
}
private struct NativeLibraryPreview:UIViewControllerRepresentable{let url:URL;func makeUIViewController(context:Context)->SFSafariViewController{SFSafariViewController(url:url)};func updateUIViewController(_ controller:SFSafariViewController,context:Context){}}

private struct NativeLibraryMergeControls:View{
    @ObservedObject var model:NativeSharedLibraryModel;let edit:NativeLibraryEdit
    var body:some View{
        if edit.snapshot["baseToken"]==nil||edit.snapshot["value"]==nil{Section{Text("此旧草稿没有原基准凭证，保留 JSON；不能自动采用当前版本进行合并。").font(.caption)}}else{
            Section("三方合并"){Text("只组合原基准、此草稿与当前已保存数据。数组作为整体冲突，不猜测元素身份。").font(.caption);if !model.notice.isEmpty{Text(model.notice).font(.caption)};Button("预览三方合并"){model.previewMerge()}.disabled(!model.editable);if !(edit.fields["mergeChoices"] as? [[String:String]] ?? []).isEmpty{Button("清除冲突选择后重新预览"){model.resetMergeChoices()}.disabled(!model.editable)}}
            if let plan=model.mergePlan{
                Section("当前修订 "+libraryText(plan,"revision")){Text("未选择 \(libraryRows(plan,"unresolved").count) 项冲突").font(.caption)}
                ForEach(Array(libraryRows(plan,"conflicts").enumerated()),id:\.offset){_,conflict in let path=libraryText(conflict,"path");Section(path.isEmpty ? "根节点":path){
                    ForEach(["base","local","remote"],id:\.self){key in if let side=conflict[key] as? NativeLibraryRecord{DisclosureGroup(["base":"原基准","local":"本地草稿","remote":"当前已保存"][key]!){Text(libraryYes(side,"exists") ? ((try? libraryJSON(side["value"] ?? NSNull())) ?? "原值不可读"):"（此属性不存在）").font(.system(.caption,design:.monospaced)).textSelection(.enabled)}}}
                    let choices=edit.fields["mergeChoices"] as? [[String:String]] ?? [];ForEach(["local","remote"],id:\.self){choice in Button((choices.contains(where:{$0["path"]==path&&$0["choose"]==choice}) ? "✓ ":"")+(choice=="local" ? "保留本地草稿":"采用当前已保存值")){model.chooseMerge(path:path,choice:choice)}.disabled(!model.editable)}
                }}
                if let value=plan["value"]{Section("完整合并结果"){Text((try? libraryJSON(value)) ?? "合并值不可读").font(.system(.caption,design:.monospaced)).textSelection(.enabled)}}
                Section{Button("确认保存这个合并"){model.commitMerge()}.disabled(!model.editable||!model.mergeReady||!libraryRows(plan,"unresolved").isEmpty)}
            }
        }
        if let pending=model.pending,pending.kind=="page-data",pending.resourceId==edit.resourceId{Section("原请求待确认"){Text("返回后可读取原记录或续办；草稿保留。").font(.caption);Button("读取原合并记录"){model.readReceipt()}.disabled(model.busy)}}
    }
}
