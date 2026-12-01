// Deferred source only; do not build or execute until requested.
import Foundation
import XCTest
import KadaKit

final class SystemDesktopContractTests:XCTestCase{
    func testImmutableCurrentFrameAndOwnView()throws{
        let host=try JSONDecoder().decode(PortalHost.self,from:Data(#"{"computer":{"id":"AAAAAAAAAAAAAAAAAAAAAA","name":"Synthetic","signKey":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","boxKey":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","urls":["https://computer.invalid"]},"origin":"https://computer.invalid","token":"SYNTHETIC_PRIVATE_TOKEN","accountId":"member","deviceId":"phone"}"#.utf8)),scope=String(repeating:"a",count:64),view=String(repeating:"b",count:43)
        let body:[String:Any]=["requestId":"original","frameId":String(repeating:"c",count:64),"input":["kind":"click","x":0.5,"y":0.25,"button":"left","count":1]]
        let command=try SystemDesktopCommand(host:host,pairingId:String(repeating:"d",count:64),scopeId:scope,kind:"input",requestId:"original",body:body,viewId:view)
        XCTAssertEqual(command.path,"/remote/api/system-desktops/"+scope+"/views/"+view+"/input")
        XCTAssertEqual(try command.result(["scopeId":scope,"kind":"input","requestId":"original","result":["id":view,"status":"unknown","held":true]])?["status"] as? String,"unknown")
        XCTAssertThrowsError(try command.result(["scopeId":scope,"kind":"input","requestId":"another","result":NSNull()]))
        XCTAssertFalse(String(decoding:try JSONEncoder().encode(command),as:UTF8.self).contains(host.token))
    }
}
