import Foundation

// Fixed OpenMaus package-format appearance/avatar contract; no remote image source.
// Original implementation/license: third_party/OpenMausBot/APPEARANCE-SOURCES.json.
public enum AssistantAppearance {
    public static let colors=["green","blue","red","orange","purple","cyan","pink","yellow","teal","coral","silver","chrome"]
    public static let crops=["circle","rounded","square"]
    public static func avatar(bytes:Data,crop:String="circle")throws->[String:Any]{
        guard !bytes.isEmpty,bytes.count<=65536,crops.contains(crop) else{throw PortalError("选择不超过 64 KiB 的 PNG、JPEG 或 WebP 图片及原裁剪方式。")}
        let header=Array(bytes.prefix(12)),mime:String
        if header.starts(with:[0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]){mime="image/png"}
        else if header.starts(with:[0xff,0xd8,0xff]){mime="image/jpeg"}
        else if header.starts(with:[0x52,0x49,0x46,0x46]),header.count>=12,Array(header[8..<12])==[0x57,0x45,0x42,0x50]{mime="image/webp"}
        else{throw PortalError("原头像必须是 PNG、JPEG 或 WebP 图片。")}
        return ["mime":mime,"data":bytes.base64EncodedString(),"crop":crop]
    }
    public static func validate(_ raw:Any)throws{
        if raw is NSNull{return}
        guard let value=raw as? [String:Any],Set(value.keys).isSubset(of:["color","mascotExpression","mascotBody","avatar"]),let color=value["color"] as? String,colors.contains(color) else{throw PortalError("选择原助手外观颜色。")}
        for(key,maximum) in [("mascotExpression",80),("mascotBody",40)]{if let raw=value[key]{guard let text=raw as? String,text.utf16.count<=maximum,!text.contains("\0") else{throw PortalError("原助手形象说明超出范围。")}}}
        if let raw=value["avatar"]{
            guard let original=raw as? [String:Any],Set(original.keys)==["mime","data","crop"],let encoded=original["data"] as? String,!encoded.isEmpty,encoded.utf8.count<=87384,encoded.range(of:"^[A-Za-z0-9+/]+={0,2}$",options:.regularExpression) != nil,encoded.utf8.count%4 != 1,let crop=original["crop"] as? String else{throw PortalError("原头像资料或裁剪不可用。")}
            let padded=encoded+String(repeating:"=",count:(4-encoded.utf8.count%4)%4)
            guard let bytes=Data(base64Encoded:padded) else{throw PortalError("原头像编码不可用。")}
            let checked=try avatar(bytes:bytes,crop:crop);guard original["mime"] as? String==checked["mime"] as? String else{throw PortalError("原头像内容与图片格式不匹配。")}
        }
    }
}
