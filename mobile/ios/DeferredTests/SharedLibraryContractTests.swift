// Deferred source only. Do not attach or execute until the user requests validation.
import Foundation
import XCTest
import KadaKit

final class SharedLibraryContractTests:XCTestCase{
    func testFrozenDataReceiptAndScopedPreview()throws{
        let host=try JSONDecoder().decode(PortalHost.self,from:Data(#"{"computer":{"id":"AAAAAAAAAAAAAAAAAAAAAA","name":"Synthetic","signKey":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","boxKey":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","urls":["https://computer.invalid"]},"origin":"https://computer.invalid","token":"SYNTHETIC_PRIVATE_TOKEN_62","accountId":"member","deviceId":"phone"}"#.utf8))
        let page="11111111-1111-4111-8111-111111111111",pairing=String(repeating:"a",count:64),request="original-page-data"
        let command=try SharedLibraryCommand(host:host,pairingId:pairing,kind:"page-data",resourceId:page,requestId:request,body:["requestId":request,"revision":4,"version":2,"generation":page,"value":["title":"未发出的草稿"]])
        let saved=try JSONEncoder().encode(command);XCTAssertFalse(String(decoding:saved,as:UTF8.self).contains(host.token));XCTAssertEqual(try JSONDecoder().decode(SharedLibraryCommand.self,from:saved),command)
        XCTAssertTrue(try command.acceptsReceipt(["id":page,"kind":"page-data","requestId":request,"result":["revision":5]]));XCTAssertFalse(try command.acceptsReceipt(["id":page,"kind":"page-data","requestId":"different-request","result":["revision":5]]))
        let cancel=try SharedLibraryCommand(host:host,pairingId:pairing,kind:"template-cancel",resourceId:String(repeating:"c",count:64),requestId:request,body:["requestId":request,"revision":3])
        XCTAssertFalse(try cancel.accepts(["id":String(repeating:"c",count:64),"revision":4,"status":"cancelled"]))
        let token=String(repeating:"a",count:32);XCTAssertEqual(try SharedLibraryCommand.preview(host:host,url:"https://computer.invalid/remote/page-preview/"+token,expiresAt:5000,now:1000).host,"computer.invalid")
        XCTAssertThrowsError(try SharedLibraryCommand.preview(host:host,url:"https://other.invalid/remote/page-preview/"+token,expiresAt:5000,now:1000));XCTAssertThrowsError(try SharedLibraryCommand.preview(host:host,url:"https://computer.invalid/remote/page-preview/"+token+"?token=private",expiresAt:5000,now:1000))
    }
}
