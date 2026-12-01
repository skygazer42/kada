// Deferred source only; do not compile or execute until the user requests validation.
import Foundation
import XCTest
import KadaKit

final class CloudRecoveryContractTests:XCTestCase{
    func testRecoveryUsesTheSameFrozenBodyAndSeparateControl()throws{
        let host=try JSONDecoder().decode(PortalHost.self,from:Data(#"{"computer":{"id":"AAAAAAAAAAAAAAAAAAAAAA","name":"Synthetic","signKey":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","boxKey":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","urls":["https://computer.invalid"]},"origin":"https://computer.invalid","token":"SYNTHETIC_PRIVATE_TOKEN","accountId":"member","deviceId":"phone"}"#.utf8))
        let scope=String(repeating:"a",count:64),pairing=String(repeating:"b",count:64),digest=String(repeating:"c",count:64),input:[String:Any]=["kind":"rebind","machineId":"bx_23456789"]
        let preview:[String:Any]=["scopeId":scope,"kind":"rebind","revision":1,"previewDigest":digest,"input":input,"account":NSNull(),"before":NSNull(),"target":["machineId":"bx_23456789"],"proof":"original-id","rename":NSNull(),"operationId":NSNull(),"effects":"Use the same original computer"]
        let command=try CloudManagementCommand(host:host,pairingId:pairing,scopeId:scope,requestId:"original",body:["requestId":"original","revision":1,"previewDigest":digest,"input":input],preview:preview)
        XCTAssertEqual(command.path,"/remote/api/cloud-management/"+scope+"/recovery/apply")
        XCTAssertEqual(try command.recoveryAction("resume").payload,command.payload)
        XCTAssertEqual(try command.recoveryAction("stop").path,"/remote/api/cloud-management/"+scope+"/recovery/stop")
        XCTAssertThrowsError(try command.recoveryAction("delete"))
        XCTAssertTrue(command.accepts(["scopeId":scope,"kind":"rebind","requestId":"original","result":["id":digest,"status":"cancelled"]]))
        XCTAssertFalse(String(decoding:try JSONEncoder().encode(command),as:UTF8.self).contains(host.token))
    }
}
