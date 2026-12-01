// Deferred source only; do not compile or execute until the user requests validation.
import Foundation
import XCTest
import KadaKit

final class CloudPhoneFilesContractTests:XCTestCase{
    func testOriginalPhoneUploadWaitAndBoundedMetadata()throws{
        let host=try JSONDecoder().decode(PortalHost.self,from:Data(#"{"computer":{"id":"AAAAAAAAAAAAAAAAAAAAAA","name":"Synthetic","signKey":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","boxKey":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","urls":["https://computer.invalid"]},"origin":"https://computer.invalid","token":"SYNTHETIC_PRIVATE_TOKEN","accountId":"member","deviceId":"phone"}"#.utf8))
        let scope=String(repeating:"a",count:64),pairing=String(repeating:"b",count:64),digest=String(repeating:"c",count:64),work=String(repeating:"d",count:64)
        let input:[String:Any]=["kind":"phone_upload","path":"/tmp/original.bin","name":"original.bin","bytes":0,"sha256":digest]
        let preview:[String:Any]=["scopeId":scope,"kind":"phone_upload","revision":1,"previewDigest":digest,"input":input,"target":["machineId":"original"],"effects":"Upload this exact file","activeWork":[]]
        let command=try CloudManagementCommand(host:host,pairingId:pairing,scopeId:scope,requestId:"original",body:["requestId":"original","revision":1,"previewDigest":digest,"input":input],preview:preview)
        XCTAssertTrue(command.accepts(["scopeId":scope,"kind":"phone_upload","requestId":"original","result":["id":work,"status":"awaiting_content"]]))
        XCTAssertFalse(command.accepts(["scopeId":scope,"kind":"phone_upload","requestId":"another","result":["id":work,"status":"complete"]]))
        XCTAssertEqual(try command.phoneContentPath(work),"/remote/api/cloud-management/"+scope+"/phone-uploads/"+work+"/content")
        XCTAssertThrowsError(try command.phoneFilePath(work))
        XCTAssertFalse(CloudManagementCommand.safeFileName("../another.bin"))
        XCTAssertFalse(String(decoding:try JSONEncoder().encode(command),as:UTF8.self).contains(host.token))
        var large=input;large["bytes"]=2147483649 as Int64;var changed=preview;changed["input"]=large
        XCTAssertThrowsError(try CloudManagementCommand(host:host,pairingId:pairing,scopeId:scope,requestId:"large",body:["requestId":"large","revision":1,"previewDigest":digest,"input":large],preview:changed))
    }
}
