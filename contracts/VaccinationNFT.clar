(define-constant ERR-NOT-AUTHORIZED u200)
(define-constant ERR-NOT-ISSUER u201)
(define-constant ERR-NOT-OWNER u202)
(define-constant ERR-INVALID-HASH u203)
(define-constant ERR-INVALID-VACCINE-TYPE u204)
(define-constant ERR-INVALID-DOSE u205)
(define-constant ERR-INVALID-EXPIRY u206)
(define-constant ERR-INVALID-BATCH u207)
(define-constant ERR-INVALID-LOCATION u208)
(define-constant ERR-INVALID-RECIPIENT u209)
(define-constant ERR-NFT-ALREADY-EXISTS u210)
(define-constant ERR-NFT-NOT-FOUND u211)
(define-constant ERR-INVALID-TIMESTAMP u212)
(define-constant ERR-AUTHORITY-NOT-VERIFIED u213)
(define-constant ERR-INVALID-UPDATE-PARAM u214)
(define-constant ERR-MAX-NFTS-EXCEEDED u215)
(define-constant ERR-INVALID-STATUS u216)
(define-constant ERR-TRANSFER-NOT-ALLOWED u217)
(define-constant ERR-UPDATE-NOT-ALLOWED u218)
(define-constant ERR-INVALID-MANUFACTURER u219)
(define-constant ERR-INVALID-PROOF u220)

(define-data-var next-nft-id uint u1)
(define-data-var max-nfts uint u100000)
(define-data-var mint-fee uint u500)
(define-data-var authority-contract (optional principal) none)

(define-non-fungible-token vaccination-nft uint)

(define-map nft-data
  uint
  {
    hash: (buff 32),
    issuer: principal,
    timestamp: uint,
    vaccine-type: (string-utf8 50),
    dose: uint,
    expiry: uint,
    batch: (string-utf8 50),
    location: (string-utf8 100),
    status: bool,
    manufacturer: (string-utf8 100),
    proof: (buff 64)
  }
)

(define-map nft-updates
  uint
  {
    update-hash: (buff 32),
    update-expiry: uint,
    update-timestamp: uint,
    updater: principal
  }
)

(define-read-only (get-nft (id uint))
  (map-get? nft-data id)
)

(define-read-only (get-nft-updates (id uint))
  (map-get? nft-updates id)
)

(define-read-only (get-owner (id uint))
  (nft-get-owner? vaccination-nft id)
)

(define-private (validate-hash (h (buff 32)))
  (if (is-eq (len h) u32)
    (ok true)
    (err ERR-INVALID-HASH))
)

(define-private (validate-vaccine-type (vt (string-utf8 50)))
  (if (and (> (len vt) u0) (<= (len vt) u50))
    (ok true)
    (err ERR-INVALID-VACCINE-TYPE))
)

(define-private (validate-dose (d uint))
  (if (and (> d u0) (<= d u5))
    (ok true)
    (err ERR-INVALID-DOSE))
)

(define-private (validate-expiry (e uint))
  (if (> e block-height)
    (ok true)
    (err ERR-INVALID-EXPIRY))
)

(define-private (validate-batch (b (string-utf8 50)))
  (if (and (> (len b) u0) (<= (len b) u50))
    (ok true)
    (err ERR-INVALID-BATCH))
)

(define-private (validate-location (l (string-utf8 100)))
  (if (and (> (len l) u0) (<= (len l) u100))
    (ok true)
    (err ERR-INVALID-LOCATION))
)

(define-private (validate-recipient (r principal))
  (if (not (is-eq r tx-sender))
    (ok true)
    (err ERR-INVALID-RECIPIENT))
)

(define-private (validate-timestamp (ts uint))
  (if (>= ts block-height)
    (ok true)
    (err ERR-INVALID-TIMESTAMP))
)

(define-private (validate-manufacturer (m (string-utf8 100)))
  (if (and (> (len m) u0) (<= (len m) u100))
    (ok true)
    (err ERR-INVALID-MANUFACTURER))
)

(define-private (validate-proof (p (buff 64)))
  (if (is-eq (len p) u64)
    (ok true)
    (err ERR-INVALID-PROOF))
)

(define-private (validate-principal (p principal))
  (if (not (is-eq p 'SP000000000000000000002Q6VF78))
    (ok true)
    (err ERR-NOT-AUTHORIZED))
)

(define-public (set-authority-contract (contract-principal principal))
  (begin
    (try! (validate-principal contract-principal))
    (asserts! (is-none (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set authority-contract (some contract-principal))
    (ok true)
  )
)

(define-public (set-max-nfts (new-max uint))
  (begin
    (asserts! (> new-max u0) (err ERR-INVALID-UPDATE-PARAM))
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set max-nfts new-max)
    (ok true)
  )
)

(define-public (set-mint-fee (new-fee uint))
  (begin
    (asserts! (>= new-fee u0) (err ERR-INVALID-UPDATE-PARAM))
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set mint-fee new-fee)
    (ok true)
  )
)

(define-public (mint
  (recipient principal)
  (hash (buff 32))
  (vaccine-type (string-utf8 50))
  (dose uint)
  (expiry uint)
  (batch (string-utf8 50))
  (location (string-utf8 100))
  (manufacturer (string-utf8 100))
  (proof (buff 64))
)
  (let (
    (next-id (var-get next-nft-id))
    (current-max (var-get max-nfts))
    (authority (var-get authority-contract))
  )
    (asserts! (< next-id current-max) (err ERR-MAX-NFTS-EXCEEDED))
    (try! (validate-hash hash))
    (try! (validate-vaccine-type vaccine-type))
    (try! (validate-dose dose))
    (try! (validate-expiry expiry))
    (try! (validate-batch batch))
    (try! (validate-location location))
    (try! (validate-manufacturer manufacturer))
    (try! (validate-proof proof))
    (try! (validate-recipient recipient))
    (asserts! (is-some authority) (err ERR-AUTHORITY-NOT-VERIFIED))
    (let ((authority-recipient (unwrap! authority (err ERR-AUTHORITY-NOT-VERIFIED))))
      (try! (stx-transfer? (var-get mint-fee) tx-sender authority-recipient))
    )
    (try! (nft-mint? vaccination-nft next-id recipient))
    (map-set nft-data next-id
      {
        hash: hash,
        issuer: tx-sender,
        timestamp: block-height,
        vaccine-type: vaccine-type,
        dose: dose,
        expiry: expiry,
        batch: batch,
        location: location,
        status: true,
        manufacturer: manufacturer,
        proof: proof
      }
    )
    (var-set next-nft-id (+ next-id u1))
    (print { event: "nft-minted", id: next-id })
    (ok next-id)
  )
)

(define-public (transfer (id uint) (recipient principal))
  (let ((owner (unwrap! (nft-get-owner? vaccination-nft id) (err ERR-NFT-NOT-FOUND))))
    (asserts! (is-eq tx-sender owner) (err ERR-NOT-OWNER))
    (try! (validate-recipient recipient))
    (try! (nft-transfer? vaccination-nft id tx-sender recipient))
    (print { event: "nft-transferred", id: id, to: recipient })
    (ok true)
  )
)

(define-public (update-nft
  (id uint)
  (update-hash (buff 32))
  (update-expiry uint)
)
  (let ((nft (map-get? nft-data id)))
    (match nft
      n
        (begin
          (asserts! (is-eq (get issuer n) tx-sender) (err ERR-NOT-AUTHORIZED))
          (try! (validate-hash update-hash))
          (try! (validate-expiry update-expiry))
          (map-set nft-data id
            {
              hash: update-hash,
              issuer: (get issuer n),
              timestamp: block-height,
              vaccine-type: (get vaccine-type n),
              dose: (get dose n),
              expiry: update-expiry,
              batch: (get batch n),
              location: (get location n),
              status: (get status n),
              manufacturer: (get manufacturer n),
              proof: (get proof n)
            }
          )
          (map-set nft-updates id
            {
              update-hash: update-hash,
              update-expiry: update-expiry,
              update-timestamp: block-height,
              updater: tx-sender
            }
          )
          (print { event: "nft-updated", id: id })
          (ok true)
        )
      (err ERR-NFT-NOT-FOUND)
    )
  )
)

(define-public (burn (id uint))
  (let ((owner (unwrap! (nft-get-owner? vaccination-nft id) (err ERR-NFT-NOT-FOUND))))
    (asserts! (is-eq tx-sender owner) (err ERR-NOT-OWNER))
    (try! (nft-burn? vaccination-nft id tx-sender))
    (map-delete nft-data id)
    (map-delete nft-updates id)
    (print { event: "nft-burned", id: id })
    (ok true)
  )
)

(define-public (get-nft-count)
  (ok (var-get next-nft-id))
)