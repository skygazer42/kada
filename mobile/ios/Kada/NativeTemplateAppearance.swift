import SwiftUI
import ImageIO

// Fixed OpenMaus package-format color/avatar/crop contract, scoped to the current paired document.
// Original source and native adaptation: third_party/OpenMausBot/APPEARANCE-SOURCES.json.
struct NativeTemplateLook{
    let color:String;let crop:String?;let avatar:CGImage?;let avatarState:String?;let expression:String?;let body:String?
}
enum NativeTemplateAppearanceData{
    static let colors:[String:UInt32]=["green":0x4d8b5f,"blue":0x4b7dbb,"red":0xb85b55,"orange":0xc17f42,"purple":0x8c6bb0,"cyan":0x449eac,"pink":0xc77b9f,"yellow":0xb69d3e,"teal":0x3e8f83,"coral":0xd18474,"silver":0x9ca3af,"chrome":0x9ca3af]
    private static func text(_ row:[String:Any],_ key:String)->String?{row[key] as? String}
    static func avatarBytes(_ avatar:[String:Any])->Data?{
        guard let mime=avatar["mime"] as? String,let crop=avatar["crop"] as? String,["circle","rounded","square"].contains(crop),let encoded=avatar["data"] as? String,!encoded.isEmpty,encoded.utf8.count<=87384,encoded.range(of:"^[A-Za-z0-9+/]+={0,2}$",options:.regularExpression) != nil,encoded.utf8.count%4 != 1 else{return nil}
        let padding=(4-encoded.utf8.count%4)%4;guard let bytes=Data(base64Encoded:encoded+String(repeating:"=",count:padding)),bytes.count<=65536 else{return nil}
        let header=Array(bytes.prefix(12));let valid:Bool
        switch mime{case "image/png":valid=header.starts(with:[0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]);case "image/jpeg":valid=header.starts(with:[0xff,0xd8,0xff]);case "image/webp":valid=header.starts(with:[0x52,0x49,0x46,0x46])&&header.count>=12&&Array(header[8..<12])==[0x57,0x45,0x42,0x50];default:valid=false}
        return valid ? bytes:nil
    }
    private static func decodeImage(_ bytes:Data)->CGImage?{
        guard let source=CGImageSourceCreateWithData(bytes as CFData,[kCGImageSourceShouldCache:false] as CFDictionary),let properties=CGImageSourceCopyPropertiesAtIndex(source,0,nil) as? [CFString:Any],let width=properties[kCGImagePropertyPixelWidth] as? Int,let height=properties[kCGImagePropertyPixelHeight] as? Int,width>0,height>0,width<=16384,height<=16384,Int64(width)*Int64(height)<=64_000_000 else{return nil}
        return CGImageSourceCreateThumbnailAtIndex(source,0,[kCGImageSourceCreateThumbnailFromImageAlways:true,kCGImageSourceThumbnailMaxPixelSize:256,kCGImageSourceCreateThumbnailWithTransform:true] as CFDictionary)
    }
    static func look(template:[String:Any],kind:String,key:String)->NativeTemplateLook?{
        guard ["agents","presets"].contains(kind),let rows=template[kind] as? [[String:Any]] else{return nil};let matches=rows.filter{text($0,"key")==key};guard matches.count==1 else{return nil}
        let metadata=matches[0]["appearance"] as? [String:Any]
        let canRead=template["canRequestInstall"] as? Bool==true
        let package: [String:Any]? = canRead ? (template["document"] as? [String:Any])?["package"] as? [String:Any]:nil
        let originals=(package?[kind] as? [[String:Any]] ?? []).filter{text($0,"key")==key},original=originals.count==1 ? originals[0]:nil
        let source=(kind=="presets" ? original?["bot"] as? [String:Any]:original)?["appearance"] as? [String:Any]
        guard let color=(source??metadata)?["color"] as? String,colors[color] != nil else{return nil}
        let avatar=source?["avatar"] as? [String:Any],image=avatar.flatMap(avatarBytes).flatMap(decodeImage)
        let selectedCrop=avatar?["crop"] as? String ?? metadata?["crop"] as? String,crop=selectedCrop.flatMap{["circle","rounded","square"].contains($0) ? $0:nil}
        let hasAvatar=metadata?["hasAvatar"] as? Bool==true,status:String?
        if avatar != nil{status=image==nil ? "原头像无法显示":nil}else if hasAvatar{status=package==nil ? (canRead ? "打开获授权详情查看头像":"头像未共享"):"原头像资料不可用"}else{status=nil}
        let expression=(source?["mascotExpression"] as? String).flatMap{$0.utf16.count<=80 ? $0:nil},body=(source?["mascotBody"] as? String).flatMap{$0.utf16.count<=40 ? $0:nil}
        return NativeTemplateLook(color:color,crop:crop,avatar:image,avatarState:status,expression:expression,body:body)
    }
}
struct NativeTemplateAppearanceSummary:View{
    let template:[String:Any]
    var body:some View{let colors=["agents","presets"].flatMap{kind in (template[kind] as? [[String:Any]] ?? []).compactMap{row in (row["appearance"] as? [String:Any])?["color"] as? String}}.filter{NativeTemplateAppearanceData.colors[$0] != nil};let unique=colors.reduce(into:[String]()){result,value in if !result.contains(value){result.append(value)}};if !unique.isEmpty{Text("来源外观颜色："+unique.joined(separator:"、")).font(.caption).foregroundStyle(.secondary)}}
}
struct NativeTemplateAppearance:View{
    private let look:NativeTemplateLook?;let name:String
    init(template:[String:Any],kind:String,key:String,name:String){self.look=NativeTemplateAppearanceData.look(template:template,kind:kind,key:key);self.name=name}
    var body:some View{if let look{
        let rgb=NativeTemplateAppearanceData.colors[look.color]!,background=Color(red:Double((rgb>>16)&255)/255,green:Double((rgb>>8)&255)/255,blue:Double(rgb&255)/255)
        HStack(alignment:.top,spacing:10){
            ZStack{background;if let avatar=look.avatar{Image(decorative:avatar,scale:1).resizable().scaledToFill()}}.frame(width:48,height:48).clipShape(RoundedRectangle(cornerRadius:look.crop=="square" ? 0:look.crop=="rounded" ? 10:24)).accessibilityLabel(look.avatar==nil ? "来源颜色 "+look.color:name+" 的来源头像")
            VStack(alignment:.leading,spacing:3){Text("来源颜色："+look.color);if let crop=look.crop{Text("头像裁剪："+(["circle":"圆形","rounded":"圆角","square":"方形"][crop] ?? crop))};if let status=look.avatarState{Text(status)};let hints=[look.expression,look.body].compactMap{$0};if !hints.isEmpty{Text(hints.joined(separator:" · "))}}.font(.caption).foregroundStyle(.secondary)
        }
    }}
}
