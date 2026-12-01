// Deferred source only. Do not compile, attach or execute until the user asks to validate.
import Foundation
import XCTest
import KadaKit

final class OrganizationGuestContractTests:XCTestCase{
    func testExactGuestScopeAndGenerationAcknowledgement()throws{
        let host=try JSONDecoder().decode(PortalHost.self,from:Data(#"{"computer":{"id":"AAAAAAAAAAAAAAAAAAAAAA","name":"Synthetic","signKey":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","boxKey":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","urls":["https://computer.invalid"]},"origin":"https://computer.invalid","token":"SYNTHETIC_PRIVATE_TOKEN_68","accountId":"owner","deviceId":"phone"}"#.utf8))
        let org="11111111-1111-4111-8111-111111111111",resource="22222222-2222-4222-8222-222222222222",join="33333333-3333-4333-8333-333333333333",pairing=String(repeating:"a",count:64)
        let selected:[String:Any]=["scope":"shared-threads","resourceId":resource,"access":["role":"viewer","files":true]]
        let body:[String:Any]=["action":"invite-guest","requestId":"original_guest_invite","revision":7,"accountId":"outside","expiresAt":1000,"accessExpiresAt":2000,"resources":[selected]]
        let command=try OrganizationCommand(host:host,pairingId:pairing,organizationId:org,title:"Original scoped guest invitation",body:body)
        let saved=try JSONEncoder().encode(command);XCTAssertFalse(String(decoding:saved,as:UTF8.self).contains(host.token));XCTAssertEqual(try JSONDecoder().decode(OrganizationCommand.self,from:saved),command)
        XCTAssertTrue(try command.accepts(["id":org,"revision":8,"invitation":["id":join,"accountId":"outside","kind":"guest","expiresAt":1000,"guest":["expiresAt":2000,"resources":[selected]]]]))
        XCTAssertFalse(try command.accepts(["id":org,"revision":8]));var duplicate=body;duplicate["resources"]=[selected,selected];XCTAssertThrowsError(try OrganizationCommand(host:host,pairingId:pairing,organizationId:org,title:"Duplicate scope",body:duplicate))
        let revoke=try OrganizationCommand(host:host,pairingId:pairing,organizationId:org,title:"Revoke original guest",body:["action":"revoke-guest","requestId":"original_revoke","revision":8,"accountId":"outside","joinId":join])
        XCTAssertTrue(try revoke.accepts(["id":org,"revision":9,"accountId":"outside","joinId":join,"revoked":true]));XCTAssertFalse(try revoke.accepts(["id":org,"revision":9,"revoked":true]))
    }
}
