import Foundation
import CoreFoundation

// Native client of original SavedPages version/CAS merge; fixed Rakazo references/license:
// third_party/Rakazo/PAGE-MERGE-SOURCES.json and NATIVE-PAGE-MERGE-SOURCES.json.
public enum PageDataMerge{
    private static func matches(_ text:String,_ pattern:String)->Bool{text.range(of:"^(?:"+pattern+")$",options:.regularExpression) != nil}
    private static func integer(_ raw:Any?,minimum:Int=0)throws->Int{guard let value=raw as? NSNumber,CFGetTypeID(value) != CFBooleanGetTypeID(),value.doubleValue.isFinite,value.doubleValue.rounded()==value.doubleValue,value.doubleValue>=Double(minimum),value.doubleValue<=9_007_199_254_740_991 else{throw PortalError("原数据修订不可用。")};return value.intValue}
    private static func encoded(_ value:Any)throws->Data{try JSONSerialization.data(withJSONObject:value,options:[.fragmentsAllowed,.sortedKeys,.withoutEscapingSlashes])}
    private static func value(_ raw:Any)throws{guard try encoded(raw).count<=256*1024 else{throw PortalError("每份原 JSON 必须在 256 KiB 内。")}}
    private static func choices(_ raw:Any?)throws->[[String:String]]{
        guard let rows=raw as? [[String:String]],rows.count<=1024 else{throw PortalError("原冲突选择不可用。")};var paths=Set<String>()
        for row in rows{guard Set(row.keys)==["path","choose"],let path=row["path"],path.utf16.count<=8192,path.isEmpty||path.hasPrefix("/"),paths.insert(path).inserted,let choice=row["choose"],["local","remote"].contains(choice) else{throw PortalError("每项原冲突路径只能明确选择一次。")}}
        return rows
    }
    private static func base(_ snapshot:[String:Any])throws->[String:Any]{
        let revision=try integer(snapshot["revision"]);guard let value=snapshot["value"],let token=snapshot["baseToken"] as? String,matches(token,"[A-Za-z0-9_-]{43}") else{throw PortalError("此原草稿没有可验证的基准；保留草稿，重新读取原数据范围后再明确处理。")};try self.value(value);return ["revision":revision,"value":value,"token":token]
    }
    public static func previewInput(snapshot:[String:Any],local:Any,choices rows:[[String:String]] = [])throws->[String:Any]{
        let version=try integer(snapshot["version"],minimum:1);guard let generation=snapshot["generation"] as? String,matches(generation,"[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}") else{throw PortalError("原数据代次不可用。")};try value(local)
        let input:[String:Any]=["mode":"merge-preview","version":version,"generation":generation,"base":try base(snapshot),"value":local,"choices":try choices(rows)];guard try encoded(input).count<=820000 else{throw PortalError("原合并请求超出载荷上限。")};return input
    }
    public static func validateCommit(_ body:[String:Any])throws{
        guard Set(body.keys)==["mode","requestId","revision","version","generation","previewToken","base","value","choices"],body["mode"] as? String=="merge",let generation=body["generation"] as? String,matches(generation,"[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}"),let token=body["previewToken"] as? String,matches(token,"[A-Za-z0-9_-]{43}"),let original=body["base"] as? [String:Any],Set(original.keys)==["revision","value","token"],let baseToken=original["token"] as? String,matches(baseToken,"[A-Za-z0-9_-]{43}"),let local=body["value"],let previous=original["value"],try encoded(body).count<=820000 else{throw PortalError("原合并字段或目标不可用。")}
        _=try integer(body["revision"]);_=try integer(body["version"],minimum:1);_=try integer(original["revision"]);_=try choices(body["choices"]);try value(local);try value(previous)
    }
    public static func validatePreview(input:[String:Any],plan:[String:Any])throws{
        guard let original=input["base"] as? [String:Any],try integer(plan["version"],minimum:1)==integer(input["version"],minimum:1),plan["generation"] as? String==input["generation"] as? String,try integer(plan["revision"])>=integer(original["revision"]),let token=plan["previewToken"] as? String,matches(token,"[A-Za-z0-9_-]{43}"),let conflicts=plan["conflicts"] as? [[String:Any]],let unresolved=plan["unresolved"] as? [[String:Any]],conflicts.count<=1024,unresolved.count<=conflicts.count else{throw PortalError("合并预览的原版本或代次不匹配。")}
        var paths=Set<String>()
        for conflict in conflicts{guard Set(conflict.keys)==["path","base","local","remote"],let path=conflict["path"] as? String,path.utf16.count<=8192,paths.insert(path).inserted else{throw PortalError("原冲突路径不可用。")};for key in ["base","local","remote"]{guard let side=conflict[key] as? [String:Any],let exists=side["exists"] as? NSNumber,CFGetTypeID(exists)==CFBooleanGetTypeID(),Set(side.keys)==Set(exists.boolValue ? ["exists","value"]:["exists"]) else{throw PortalError("原冲突值不可用。")}}}
        guard unresolved.allSatisfy({($0["path"] as? String).map{paths.contains($0)}==true}) else{throw PortalError("未选择的冲突不属于原预览。")};if unresolved.isEmpty{guard let merged=plan["value"] else{throw PortalError("完整合并结果不可用。")};try value(merged)}
    }
    public static func commitFields(input:[String:Any],plan:[String:Any])throws->[String:Any]{
        try validatePreview(input:input,plan:plan);guard let unresolved=plan["unresolved"] as? [[String:Any]],unresolved.isEmpty else{throw PortalError("先选择每个冲突路径，再预览完整结果。")};var result=input;result["mode"]="merge";result["revision"]=plan["revision"];result["previewToken"]=plan["previewToken"];return result
    }
    public static func matchesDraft(body:[String:Any],snapshot:[String:Any],local:Any,choices:[[String:String]] = [])throws->Bool{
        guard body["mode"] as? String=="merge",body["version"] as? Int==snapshot["version"] as? Int,body["generation"] as? String==snapshot["generation"] as? String,let value=body["value"],let original=body["base"],let selected=body["choices"] else{return false};return try encoded(value)==encoded(local)&&encoded(original)==encoded(base(snapshot))&&encoded(selected)==encoded(choices)
    }
}
