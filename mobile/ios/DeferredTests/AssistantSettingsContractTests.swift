// Deferred source only. Do not attach/build/execute until the user requests validation.
import Foundation
import XCTest
import KadaKit

final class AssistantSettingsContractTests:XCTestCase{
    func testFrozenOriginAndNativeNoOpReceipt()throws{
        let host=try JSONDecoder().decode(PortalHost.self,from:Data(#"{"computer":{"id":"AAAAAAAAAAAAAAAAAAAAAA","name":"Synthetic","signKey":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","boxKey":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","urls":["https://computer.invalid"]},"origin":"https://computer.invalid","token":"SYNTHETIC_PRIVATE_TOKEN_67","accountId":"member","deviceId":"phone"}"#.utf8))
        let project=String(repeating:"a",count:64),pairing=String(repeating:"b",count:64),role="11111111-1111-4111-8111-111111111111",request="original-assistant-edit"
        let command=try AssistantSettingsCommand(host:host,pairingId:pairing,projectId:project,kind:"update",roleId:role,requestId:request,body:["revision":4,"description":"Original edit","requestId":request])
        let saved=try JSONEncoder().encode(command);XCTAssertFalse(String(decoding:saved,as:UTF8.self).contains(host.token));XCTAssertEqual(try JSONDecoder().decode(AssistantSettingsCommand.self,from:saved),command)
        XCTAssertTrue(try command.accepts(["projectId":project,"kind":"update","requestId":request,"id":role,"revision":4]));XCTAssertTrue(try command.accepts(["projectId":project,"kind":"update","requestId":request,"id":role,"revision":5]))
        XCTAssertFalse(try command.accepts(["projectId":project,"kind":"update","requestId":"another-intent","id":role,"revision":5]))
        XCTAssertTrue(try command.acceptsReceipt(["projectId":project,"kind":"update","requestId":request,"roleId":role,"result":["id":role,"revision":5,"recorded":true]]));XCTAssertFalse(try command.acceptsReceipt(["projectId":project,"kind":"update","requestId":request,"roleId":role,"result":NSNull()]))
        XCTAssertFalse(command.belongs(host:host,session:["accountId":"member","deviceId":"phone","pairingId":String(repeating:"c",count:64)]))
        XCTAssertThrowsError(try AssistantSettingsCommand(host:host,pairingId:pairing,projectId:project,kind:"update",roleId:role,requestId:request,body:["revision":4,"requestId":request,"confirmed":true]))
        XCTAssertEqual(try command.path(),"/remote/api/assistant-projects/"+project+"/roles/"+role)
    }
}
