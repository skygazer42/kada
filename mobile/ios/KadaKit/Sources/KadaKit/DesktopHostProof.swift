import Foundation
import CryptoKit
import CoreFoundation

// Original Codync native host Ed25519 identity; signed software/session binding, not TPM attestation.
public enum DesktopHostProof{
    public static func nonce()->String{var generator=SystemRandomNumberGenerator();let bytes=(0..<32).map{_ in UInt8.random(in:0...255,using:&generator)};return Data(bytes).base64EncodedString().replacingOccurrences(of:"+",with:"-").replacingOccurrences(of:"/",with:"_").replacingOccurrences(of:"=",with:"")}
    private static func decode(_ value:String)->Data?{let text=value.replacingOccurrences(of:"-",with:"+").replacingOccurrences(of:"_",with:"/");return Data(base64Encoded:text+String(repeating:"=",count:(4-text.count%4)%4))}
    public static func verify(host:PortalHost,scopeId:String,driverKey:String,nonce:String,response:[String:Any],previousSession:String?=nil)throws->String{
        guard response["computerId"] as? String==host.id,response["signKey"] as? String==host.computer.signKey,let encoded=response["payload"] as? String,encoded.utf8.count<=8192,let payload=Data(base64Encoded:encoded),payload.count<=4096,let signatureText=response["signature"] as? String,let signature=decode(signatureText),signature.count==64,let key=decode(host.computer.signKey),key.count==32,let publicKey=try? Curve25519.Signing.PublicKey(rawRepresentation:key),publicKey.isValidSignature(signature,for:payload),let value=try JSONSerialization.jsonObject(with:payload) as? [String:Any] else{throw PortalError("原桌面宿主签名不匹配。")}
        let identity=Data(SHA256.hash(data:key).prefix(16)).base64EncodedString().replacingOccurrences(of:"+",with:"-").replacingOccurrences(of:"/",with:"_").replacingOccurrences(of:"=",with:"")
        guard identity==host.id,Set(value.keys)==["version","type","computerId","scopeId","driverKey","deviceId","sessionId","physicalSession","nonce","issuedAt","expiresAt"],value["version"] as? Int==1,value["type"] as? String=="kada/system-desktop-host/v1",value["computerId"] as? String==host.id,value["scopeId"] as? String==scopeId,value["driverKey"] as? String==driverKey,value["nonce"] as? String==nonce,let issued=value["issuedAt"] as? NSNumber,let expires=value["expiresAt"] as? NSNumber,CFGetTypeID(issued) != CFBooleanGetTypeID(),CFGetTypeID(expires) != CFBooleanGetTypeID(),let session=value["physicalSession"] as? String,session.range(of:"^win-[a-f0-9]{64}$",options:.regularExpression) != nil,previousSession==nil||previousSession==session else{throw PortalError("原桌面宿主、驱动、会话或挑战已变化。")}
        let now=Date().timeIntervalSince1970*1000;guard issued.doubleValue<=now+5000,expires.doubleValue>now,expires.doubleValue-issued.doubleValue>0,expires.doubleValue-issued.doubleValue<=30000 else{throw PortalError("原桌面身份挑战已过期。")};return session
    }
}
