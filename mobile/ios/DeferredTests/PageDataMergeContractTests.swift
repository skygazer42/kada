// Deferred source only. Do not attach or execute until the user requests validation.
import Foundation
import XCTest
import KadaKit

final class PageDataMergeContractTests:XCTestCase{
    func testOriginalPreviewBaseCommitAndReceipt()throws{
        let page="11111111-1111-4111-8111-111111111111",snapshot:[String:Any]=["revision":2,"version":1,"generation":page,"baseToken":String(repeating:"a",count:43),"value":["a":1,"b":1]],local=["a":2,"b":1]
        let input=try PageDataMerge.previewInput(snapshot:snapshot,local:local),plan:[String:Any]=["revision":3,"version":1,"generation":page,"previewToken":String(repeating:"b",count:43),"conflicts":[[String:Any]](),"unresolved":[[String:Any]](),"value":["a":2,"b":2]]
        var body=try PageDataMerge.commitFields(input:input,plan:plan);body["requestId"]="original-merge";try PageDataMerge.validateCommit(body)
        XCTAssertEqual(body["revision"] as? Int,3);XCTAssertEqual((body["base"] as? [String:Any])?["revision"] as? Int,2);XCTAssertTrue(try PageDataMerge.matchesDraft(body:body,snapshot:snapshot,local:local));XCTAssertFalse(try PageDataMerge.matchesDraft(body:body,snapshot:snapshot,local:["a":99]))
        var changed=plan;changed["generation"]="22222222-2222-4222-8222-222222222222";XCTAssertThrowsError(try PageDataMerge.validatePreview(input:input,plan:changed))
        let host=try JSONDecoder().decode(PortalHost.self,from:Data(#"{"computer":{"id":"AAAAAAAAAAAAAAAAAAAAAA","name":"Synthetic","signKey":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","boxKey":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","urls":["https://computer.invalid"]},"origin":"https://computer.invalid","token":"SYNTHETIC_PRIVATE_81","accountId":"owner","deviceId":"phone"}"#.utf8))
        let command=try SharedLibraryCommand(host:host,pairingId:String(repeating:"c",count:64),kind:"page-data",resourceId:page,requestId:"original-merge",body:body)
        XCTAssertTrue(try command.accepts(["pageId":page,"kind":"page-data","requestId":"original-merge","revision":4]));XCTAssertFalse(try command.accepts(["pageId":page,"kind":"page-data","requestId":"other","revision":4]));XCTAssertTrue(try command.acceptsReceipt(["id":page,"kind":"page-data","requestId":"original-merge","result":["revision":4]]))
        body["mode"]="merge-preview";XCTAssertThrowsError(try SharedLibraryCommand(host:host,pairingId:String(repeating:"c",count:64),kind:"page-data",resourceId:page,requestId:"original-merge",body:body))
    }
}
