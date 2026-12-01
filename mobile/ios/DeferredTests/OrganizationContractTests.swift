// Deferred source scenarios only. Not attached or executed until native validation is requested.
import Foundation
import XCTest
import KadaKit

final class OrganizationContractTests: XCTestCase {
    func testFrozenOriginalPairingCommandAndReceipt() throws {
        let host = try JSONDecoder().decode(PortalHost.self,from:Data(#"{"computer":{"id":"AAAAAAAAAAAAAAAAAAAAAA","name":"Synthetic","signKey":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","boxKey":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","urls":["https://computer.invalid"]},"origin":"https://computer.invalid","token":"SYNTHETIC_PRIVATE_TOKEN_37","accountId":"owner","deviceId":"phone"}"#.utf8))
        let org="11111111-1111-4111-8111-111111111111",project="22222222-2222-4222-8222-222222222222",pairing=String(repeating:"a",count:64)
        let body:[String:Any] = ["action":"rename-project","name":"Original request","revision":7,"projectId":project,"projectRevision":3,"requestId":"original-native-request"]
        let command=try OrganizationCommand(host:host,pairingId:pairing,organizationId:org,title:"Rename original project",body:body)
        let saved=try JSONEncoder().encode(command);XCTAssertFalse(String(decoding:saved,as:UTF8.self).contains(host.token));XCTAssertEqual(try JSONDecoder().decode(OrganizationCommand.self,from:saved),command)
        XCTAssertTrue(command.belongs(host:host,session:["accountId":"owner","deviceId":"phone","pairingId":pairing]))
        XCTAssertFalse(command.belongs(host:host,session:["accountId":"owner","deviceId":"phone","pairingId":String(repeating:"b",count:64)]))
        XCTAssertTrue(try command.accepts(["id":org,"revision":8,"projectId":project,"projectRevision":4]))
        XCTAssertFalse(try command.accepts(["id":org,"revision":7,"projectId":project,"projectRevision":4]))
        XCTAssertThrowsError(try OrganizationCommand(host:host,pairingId:pairing,organizationId:org,title:"Unallowed host action",body:["action":"register-resource","revision":7,"requestId":"unallowed-host-action"]))
    }
}
