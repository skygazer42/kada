// Codync original Keychain helper with Kada entitlement key. Apache-2.0.
import Foundation
import Security
import CryptoKit
import os

enum Keychain {
    struct Failure: LocalizedError {
        let status: OSStatus
        var errorDescription: String? { "Keychain error \(status)" }
    }

    /// iOS app, widgets and notification extension share `KadaKeychainGroup` from Info.plist.
    /// An unsigned build leaves `$(AppIdentifierPrefix)` empty; a group without the team prefix
    /// would fail with -34018, so it is left unset there.
    private static let accessGroup: String? = {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "KadaKeychainGroup") as? String,
              group.range(of: #"^[A-Z0-9]{10}\."#, options: .regularExpression) != nil else { return nil }
        return group
    }()

    static func query(service: String, account: String) -> [CFString: Any] {
        var q: [CFString: Any] = [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: service,
            kSecAttrAccount: account,
            kSecAttrSynchronizable: false,
        ]
        if let accessGroup, !accessGroup.isEmpty { q[kSecAttrAccessGroup] = accessGroup }
        return q
    }

    #if DEBUG
    /// The Kit's test bundle has no Keychain entitlement (-34018), so tests keep keys here; nil uses the Keychain.
    static let memory = OSAllocatedUnfairLock<[String: Data]?>(initialState: nil)
    #endif

    static func read(service: String, account: String) throws -> Data? {
        #if DEBUG
        if let stored = memory.withLock({ $0 }) { return stored["\(service)/\(account)"] }
        #endif
        var q = query(service: service, account: account)
        q[kSecReturnData] = true
        q[kSecMatchLimit] = kSecMatchLimitOne
        var out: CFTypeRef?
        switch SecItemCopyMatching(q as CFDictionary, &out) {
        case errSecSuccess: return out as? Data
        case errSecItemNotFound:
            guard accessGroup != nil,Bundle.main.bundleIdentifier=="app.kada.mobile" else{return nil}
            q.removeValue(forKey:kSecAttrAccessGroup)
            var legacy:CFTypeRef?
            let status=SecItemCopyMatching(q as CFDictionary,&legacy)
            if status==errSecItemNotFound{return nil}
            guard status==errSecSuccess,let raw=legacy as? Data else{throw Failure(status:status)}
            do{try add(raw,service:service,account:account)}catch let error as Failure where error.status==errSecDuplicateItem{}
            SecItemDelete(q as CFDictionary)
            return raw
        case let status: throw Failure(status: status)
        }
    }

    /// Stores a new key; if another process won the race, returns the one it stored.
    static func create<K: RawKey>(service: String, account: String, _ make: () -> K) throws -> K {
        let key = make()
        do {
            try add(key.rawRepresentation, service: service, account: account)
            return key
        } catch let error as Failure where error.status == errSecDuplicateItem {
            guard let raw = try read(service: service, account: account) else { throw Failure(status: errSecItemNotFound) }
            return try K(rawRepresentation: raw)
        }
    }

    static func add(_ raw: Data, service: String, account: String) throws {
        #if DEBUG
        if memory.withLock({ $0 != nil }) {
            try memory.withLock { stored in
                guard stored?["\(service)/\(account)"] == nil else { throw Failure(status: errSecDuplicateItem) }
                stored?["\(service)/\(account)"] = raw
            }
            return
        }
        #endif
        var q = query(service: service, account: account)
        q[kSecValueData] = raw
        q[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(q as CFDictionary, nil)
        guard status == errSecSuccess else { throw Failure(status: status) }
    }

    static func delete(service: String, account: String) {
        #if DEBUG
        if memory.withLock({ $0 != nil }) { memory.withLock { $0?["\(service)/\(account)"] = nil }; return }
        #endif
        SecItemDelete(query(service: service, account: account) as CFDictionary)
    }

    /// Every key of `service`, whichever account context holds it.
    static func deleteAll(service: String) {
        #if DEBUG
        if memory.withLock({ $0 != nil }) { memory.withLock { $0 = $0?.filter { !$0.key.hasPrefix("\(service)/") } }; return }
        #endif
        var q = query(service: service, account: "")
        q.removeValue(forKey: kSecAttrAccount)
        SecItemDelete(q as CFDictionary)
    }
}

protocol RawKey {
    var rawRepresentation: Data { get }
    init<D: ContiguousBytes>(rawRepresentation: D) throws
}

extension Curve25519.Signing.PrivateKey: RawKey {}
extension Curve25519.KeyAgreement.PrivateKey: RawKey {}
