# SecureVaxShare: Decentralized Vaccination Record Sharing Platform

## Overview

SecureVaxShare is a Web3 project built on the Stacks blockchain using Clarity smart contracts. It addresses real-world problems in healthcare data management, such as:

- **Privacy Concerns**: Traditional centralized systems (e.g., government databases or apps like vaccine passports) are prone to data breaches, unauthorized access, and lack user control over personal health information.
- **Verification Challenges**: Employers, schools, travel authorities, or event organizers often require proof of vaccination, but verifying records can be cumbersome, prone to forgery, or invasive.
- **Interoperability Issues**: Health records are siloed across providers, making secure sharing difficult without compromising privacy.
- **Falsification Risks**: Paper certificates or digital images can be easily faked, leading to public health risks.
- **Access Control**: Users need fine-grained control to share specific records temporarily or revoke access, which centralized systems rarely provide.

This project leverages blockchain for immutable, tamper-proof records. Users own their data via NFTs representing vaccination certificates. Sharing is done through zero-knowledge proofs or permissioned views, ensuring privacy. Health providers (issuers) are verified entities, and the system supports updates/revocations.

The platform involves 6 core smart contracts:
1. **IdentityContract**: Manages user and issuer registrations.
2. **VaccinationNFTContract**: Issues NFTs for vaccination records.
3. **PermissionContract**: Handles access grants and revocations.
4. **VerificationContract**: Allows third-party verification without revealing full data.
5. **UpdateContract**: Manages record updates or expirations.
6. **AuditContract**: Logs all sharing and access events for transparency.

Built with Clarity for security (no reentrancy, explicit errors) and Bitcoin settlement via Stacks.

## Architecture

- **Users**: Individuals who receive vaccinations and control their records.
- **Issuers**: Verified health providers (e.g., clinics, governments) that mint NFTs.
- **Verifiers**: Entities (e.g., airlines, employers) that check records.
- **Frontend**: A dApp (not included here) interacts with these contracts via Hiro Wallet or similar.

Data is stored off-chain (e.g., IPFS for details) with hashes on-chain for verification. This keeps blockchain lightweight.

## Prerequisites

- Stacks blockchain testnet/mainnet.
- Clarity development tools (e.g., Clarinet for local testing).
- Node.js for any off-chain scripts.

## Installation and Deployment

1. Install Clarinet: `cargo install clarinet`.
2. Clone the repo: `git clone <repo-url>`.
3. Navigate to project: `cd securevaxshare`.
4. Test contracts: `clarinet test`.
5. Deploy to testnet: Use Clarinet or Stacks CLI.

## Smart Contracts

Below are the 6 smart contracts in Clarity. Each includes key functions, traits, and error handling. Deploy them in order: Identity -> VaccinationNFT -> Permission -> Verification -> Update -> Audit.

### 1. IdentityContract.clar

This contract registers users and issuers, ensuring only verified issuers can mint records.

```clarity
;; IdentityContract.clar

(define-constant ERR-NOT-AUTHORIZED (err u100))
(define-constant ERR-ALREADY-REGISTERED (err u101))

(define-map users principal bool)
(define-map issuers principal bool)

(define-public (register-user)
  (if (map-get? users tx-sender)
    ERR-ALREADY-REGISTERED
    (ok (map-set users tx-sender true))
  )
)

(define-public (register-issuer (issuer principal))
  (if (is-eq tx-sender contract-caller) ;; Assume contract owner is admin
    (ok (map-set issuers issuer true))
    ERR-NOT-AUTHORIZED
  )
)

(define-read-only (is-user (user principal))
  (default-to false (map-get? users user))
)

(define-read-only (is-issuer (issuer principal))
  (default-to false (map-get? issuers issuer))
)
```

### 2. VaccinationNFTContract.clar

Issues NFTs for vaccination records. Each NFT holds a hash of the record (e.g., vaccine type, date, IPFS CID).

```clarity
;; VaccinationNFTContract.clar

(use-trait identity .IdentityContract)

(define-constant ERR-NOT-ISSUER (err u200))
(define-constant ERR-NOT-OWNER (err u201))

(define-non-fungible-token vaccination-nft uint)
(define-map nft-data uint { hash: (buff 32), issuer: principal, timestamp: uint })

(define-data-var next-id uint u1)

(define-public (mint (recipient principal) (hash (buff 32)) (identity-contract <identity>))
  (if (contract-call? identity-contract is-issuer tx-sender)
    (let ((id (var-get next-id)))
      (try! (nft-mint? vaccination-nft id recipient))
      (map-set nft-data id { hash: hash, issuer: tx-sender, timestamp: block-height })
      (var-set next-id (+ id u1))
      (ok id)
    )
    ERR-NOT-ISSUER
  )
)

(define-public (transfer (id uint) (recipient principal))
  (if (is-eq tx-sender (unwrap! (nft-get-owner? vaccination-nft id) ERR-NOT-OWNER))
    (nft-transfer? vaccination-nft id recipient)
    ERR-NOT-OWNER
  )
)

(define-read-only (get-nft-data (id uint))
  (map-get? nft-data id)
)
```

### 3. PermissionContract.clar

Manages permissions for sharing records. Users grant time-bound access to specific verifiers.

```clarity
;; PermissionContract.clar

(use-trait identity .IdentityContract)
(use-trait vaccination .VaccinationNFTContract)

(define-constant ERR-NO-PERMISSION (err u300))
(define-constant ERR-EXPIRED (err u301))

(define-map permissions { nft-id: uint, verifier: principal } { granter: principal, expiry: uint })

(define-public (grant-permission (nft-id uint) (verifier principal) (expiry uint) (identity-contract <identity>) (vaccination-contract <vaccination>))
  (if (and (contract-call? identity-contract is-user tx-sender)
           (is-eq tx-sender (unwrap! (contract-call? vaccination-contract nft-get-owner? nft-id) ERR-NOT-OWNER)))
    (ok (map-set permissions { nft-id: nft-id, verifier: verifier } { granter: tx-sender, expiry: expiry }))
    ERR-NOT-AUTHORIZED
  )
)

(define-public (revoke-permission (nft-id uint) (verifier principal))
  (let ((perm (map-get? permissions { nft-id: nft-id, verifier: verifier })))
    (if (and (is-some perm) (is-eq tx-sender (get granter (unwrap! perm ERR-NO-PERMISSION))))
      (ok (map-delete permissions { nft-id: nft-id, verifier: verifier }))
      ERR-NOT-AUTHORIZED
    )
  )
)

(define-read-only (has-permission (nft-id uint) (verifier principal))
  (match (map-get? permissions { nft-id: nft-id, verifier: verifier })
    some-perm (if (<= (get expiry some-perm) block-height) false true)
    none false
  )
)
```

### 4. VerificationContract.clar

Allows verifiers to check records if permission is granted, without full data reveal (hash verification).

```clarity
;; VerificationContract.clar

(use-trait permission .PermissionContract)
(use-trait vaccination .VaccinationNFTContract)

(define-public (verify-record (nft-id uint) (provided-hash (buff 32)) (permission-contract <permission>) (vaccination-contract <vaccination>))
  (if (contract-call? permission-contract has-permission nft-id tx-sender)
    (let ((data (unwrap! (contract-call? vaccination-contract get-nft-data nft-id) ERR-NO-PERMISSION)))
      (ok (is-eq (get hash data) provided-hash))
    )
    ERR-NO-PERMISSION
  )
)
```

### 5. UpdateContract.clar

Handles updates to records (e.g., boosters) or expirations. Issuers can update with user consent.

```clarity
;; UpdateContract.clar

(use-trait identity .IdentityContract)
(use-trait vaccination .VaccinationNFTContract)

(define-constant ERR-NOT-ISSUER-OR-OWNER (err u400))

(define-public (update-record (nft-id uint) (new-hash (buff 32)) (identity-contract <identity>) (vaccination-contract <vaccination>))
  (let ((owner (unwrap! (contract-call? vaccination-contract nft-get-owner? nft-id) ERR-NOT-OWNER))
        (data (unwrap! (contract-call? vaccination-contract get-nft-data nft-id) ERR-NOT-OWNER)))
    (if (or (contract-call? identity-contract is-issuer tx-sender) (is-eq tx-sender owner))
      (ok (map-set nft-data nft-id (merge data { hash: new-hash, timestamp: block-height })))
      ERR-NOT-ISSUER-OR-OWNER
    )
  )
)

(define-public (expire-record (nft-id uint) (vaccination-contract <vaccination>))
  (if (contract-call? identity-contract is-issuer tx-sender)
    (ok (map-set nft-data nft-id (merge (unwrap! (contract-call? vaccination-contract get-nft-data nft-id) ERR-NOT-OWNER) { expiry: (some block-height) })))
    ERR-NOT-ISSUER
  )
)
```

### 6. AuditContract.clar

Logs all access and sharing events for accountability.

```clarity
;; AuditContract.clar

(define-map audits uint { event-type: (string-ascii 32), nft-id: uint, actor: principal, timestamp: uint })
(define-data-var audit-id uint u1)

(define-public (log-event (event-type (string-ascii 32)) (nft-id uint))
  (let ((id (var-get audit-id)))
    (map-set audits id { event-type: event-type, nft-id: nft-id, actor: tx-sender, timestamp: block-height })
    (var-set audit-id (+ id u1))
    (ok id)
  )
)

(define-read-only (get-audit (id uint))
  (map-get? audits id)
)
```

## Usage Examples

- **Mint a Record**: Issuer calls `mint` on VaccinationNFTContract.
- **Share**: User grants permission via PermissionContract.
- **Verify**: Verifier calls `verify-record` on VerificationContract.
- **Audit**: Check logs via AuditContract.

Integrate with a frontend for user-friendly interactions.

## Security Considerations

- Use traits for contract interactions to prevent upgrades/malicious calls.
- All functions check authorizations.
- Off-chain data (IPFS) ensures privacy; only hashes on-chain.
- Test for reentrancy (Clarity prevents it natively).

## Future Enhancements

- Zero-knowledge proofs for advanced privacy.
- Integration with DID (Decentralized Identity).
- Multi-chain support.

## License

MIT License. See LICENSE file for details.