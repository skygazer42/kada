// Deferred source only. Not attached or executed until native validation is requested.
import Foundation
import XCTest
import KadaKit

final class SharedWorkContractTests:XCTestCase{
    func testOriginalMetadataAndControlObservationAreNotExecutionProof()throws{
        let host=try JSONDecoder().decode(PortalHost.self,from:Data(#"{"computer":{"id":"AAAAAAAAAAAAAAAAAAAAAA","name":"Synthetic","signKey":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","boxKey":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","urls":["https://computer.invalid"]},"origin":"https://computer.invalid","token":"SYNTHETIC_PRIVATE_TOKEN_61","accountId":"member","deviceId":"phone"}"#.utf8))
        let resource="11111111-1111-4111-8111-111111111111",run="22222222-2222-4222-8222-222222222222",pairing=String(repeating:"a",count:64),request="original-work-request"
        let edit=try SharedWorkCommand(host:host,pairingId:pairing,kind:"item-edit",resourceId:resource,requestId:request,title:"Edit original card",body:["revision":4,"priority":"high","requestId":request])
        let saved=try JSONEncoder().encode(edit);XCTAssertFalse(String(decoding:saved,as:UTF8.self).contains(host.token));XCTAssertEqual(try JSONDecoder().decode(SharedWorkCommand.self,from:saved),edit)
        XCTAssertTrue(try edit.accepts(["id":resource,"revision":5,"requestId":request]));XCTAssertFalse(try edit.accepts(["id":run,"revision":5,"requestId":request]))
        let control=try SharedWorkCommand(host:host,pairingId:pairing,kind:"run-control",resourceId:resource,requestId:request,title:"Pause original run",body:["action":"pause","version":String(repeating:"b",count:64)],runId:run)
        XCTAssertTrue(try control.accepts(["updated":true,"taskId":run,"workItemId":resource]));XCTAssertFalse(try control.acceptsReceipt(["kind":"run-control","resourceId":resource,"runId":run,"requestId":request,"result":NSNull(),"observed":["control":"paused"]]))
        XCTAssertThrowsError(try SharedWorkCommand(host:host,pairingId:pairing,kind:"run-control",resourceId:resource,requestId:request,title:"Unallowed extra grant",body:["action":"pause","version":String(repeating:"b",count:64),"confirmed":true],runId:run))
    }
}
