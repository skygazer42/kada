// Deferred app-target source only; do not attach/build/run before user-requested validation.
import Foundation
import XCTest
import KadaKit
@testable import Kada

final class NativeVoiceTargetContractTests:XCTestCase{
    func testOriginalTargetAndBodyCannotGainBudgetOrAnotherPairing()throws{
        let host=try JSONDecoder().decode(PortalHost.self,from:Data(#"{"computer":{"id":"AAAAAAAAAAAAAAAAAAAAAA","name":"Synthetic","signKey":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","boxKey":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","urls":["https://computer.invalid"]},"origin":"https://computer.invalid","token":"SYNTHETIC_PRIVATE_TOKEN_71","accountId":"member","deviceId":"phone"}"#.utf8))
        let room="11111111-1111-4111-8111-111111111111",member="22222222-2222-4222-8222-222222222222",call="33333333-3333-4333-8333-333333333333",pairing=String(repeating:"a",count:64)
        let target=VoiceCallTarget(kind:"room",taskId:room,title:"Original team/member",roomRevision:4,memberId:member,memberRevision:7),command=try VoiceCallStartCommand(host:host,pairingId:pairing,callId:call,target:target)
        let saved=try JSONEncoder().encode(command);XCTAssertFalse(String(decoding:saved,as:UTF8.self).contains(host.token));XCTAssertEqual(try JSONDecoder().decode(VoiceCallStartCommand.self,from:saved),command)
        XCTAssertEqual(target.prefix,"/remote/api/shared-rooms/"+room+"/voice-calls");XCTAssertTrue(try target.matchesWire(target.body()["target"]))
        var changed=target;changed.memberRevision=8;XCTAssertFalse(target.sameScope(changed));XCTAssertFalse(command.belongs(host:host,session:["accountId":"member","deviceId":"phone","pairingId":String(repeating:"b",count:64)]))
        XCTAssertTrue(try VoiceCallTarget(kind:"chat",taskId:room,title:"Original private").body().isEmpty)
        XCTAssertThrowsError(try VoiceCallTarget.directory(["chats":[],"rooms":[["id":room,"title":"Original","roomRevision":true,"members":[["id":member,"name":"Member","revision":7]]]]]))
    }
}
