// Deferred source only. Do not attach/build/execute until the user requests validation.
import Foundation
import XCTest
import KadaKit

final class TeamSettingsContractTests:XCTestCase{
    func testFrozenTeamFieldsOriginalReceiptAndScope()throws{
        let host=try JSONDecoder().decode(PortalHost.self,from:Data(#"{"computer":{"id":"AAAAAAAAAAAAAAAAAAAAAA","name":"Synthetic","signKey":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","boxKey":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","urls":["https://computer.invalid"]},"origin":"https://computer.invalid","token":"SYNTHETIC_PRIVATE_TOKEN_67","accountId":"member","deviceId":"phone"}"#.utf8))
        let project=String(repeating:"a",count:64),pairing=String(repeating:"b",count:64),team="11111111-1111-4111-8111-111111111111",first="22222222-2222-4222-8222-222222222222",second="33333333-3333-4333-8333-333333333333",request="original-team-edit"
        let members:[[String:Any]]=[["id":first,"revision":2],["id":second,"revision":4]],body:[String:Any]=["requestId":request,"revision":7,"title":"Original team","members":members]
        let command=try TeamSettingsCommand(host:host,pairingId:pairing,projectId:project,kind:"update",teamId:team,requestId:request,body:body)
        let stored=try JSONEncoder().encode(command);XCTAssertFalse(String(decoding:stored,as:UTF8.self).contains(host.token));XCTAssertEqual(try JSONDecoder().decode(TeamSettingsCommand.self,from:stored),command)
        XCTAssertEqual(try command.path(),"/remote/api/team-projects/"+project+"/teams/"+team)
        let acknowledgement:[String:Any]=["projectId":project,"kind":"update","requestId":request,"id":team,"title":"Original team","revision":8,"control":"active","members":members.map{row in var next=row;next["name"]="Synthetic";return next}]
        XCTAssertTrue(try command.accepts(acknowledgement));var wrong=acknowledgement;wrong["requestId"]="another-intent";XCTAssertFalse(try command.accepts(wrong))
        let receipt:[String:Any]=["projectId":project,"kind":"update","requestId":request,"teamId":team,"result":["id":team,"revision":8,"recorded":true]]
        XCTAssertTrue(try command.acceptsReceipt(receipt));var missing=receipt;missing["result"]=NSNull();XCTAssertFalse(try command.acceptsReceipt(missing))
        XCTAssertFalse(command.belongs(host:host,session:["accountId":"member","deviceId":"phone","pairingId":String(repeating:"c",count:64)]))
        var expanded=body;expanded["workspace"]="another-project";XCTAssertThrowsError(try TeamSettingsCommand(host:host,pairingId:pairing,projectId:project,kind:"update",teamId:team,requestId:request,body:expanded))
        var duplicated=body;duplicated["members"]=[members[0],members[0]];XCTAssertThrowsError(try TeamSettingsCommand(host:host,pairingId:pairing,projectId:project,kind:"update",teamId:team,requestId:request,body:duplicated))
    }
}
