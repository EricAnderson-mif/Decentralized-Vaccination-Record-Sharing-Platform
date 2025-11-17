(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-NO-PERMISSION u101)
(define-constant ERR-PERMISSION-EXPIRED u102)
(define-constant ERR-INVALID-EXPIRY u103)
(define-constant ERR-INVALID-NFT-ID u104)
(define-constant ERR-ALREADY-GRANTED u105)
(define-constant ERR-NOT-OWNER u106)

(define-map permissions
  { nft-id: uint, verifier: principal }
  { owner: principal, expiry: uint, created-at: uint }
)

(define-map revoked-permissions
  { nft-id: uint, verifier: principal }
  uint
)

(define-data-var nonce uint u0)

(define-read-only (get-permission (nft-id uint) (verifier principal))
  (map-get? permissions { nft-id: nft-id, verifier: verifier })
)

(define-read-only (has-active-permission (nft-id uint) (verifier principal))
  (match (map-get? permissions { nft-id: nft-id, verifier: verifier })
    perm (and (> (get expiry perm) block-height)
              (is-none (map-get? revoked-permissions { nft-id: nft-id, verifier: verifier })))
    false
  )
)

(define-read-only (is-permission-revoked (nft-id uint) (verifier principal))
  (is-some (map-get? revoked-permissions { nft-id: nft-id, verifier: verifier }))
)

(define-private (valid-expiry (expiry uint))
  (and (> expiry block-height) (<= expiry (+ block-height u525600)))
)

(define-public (grant-permission
    (nft-id uint)
    (verifier principal)
    (expiry uint)
    (owner-proof principal))
  (let ((sender tx-sender))
    (asserts! (is-eq sender owner-proof) (err ERR-NOT-AUTHORIZED))
    (asserts! (> nft-id u0) (err ERR-INVALID-NFT-ID))
    (asserts! (valid-expiry expiry) (err ERR-INVALID-EXPIRY))
    (asserts! (is-none (map-get? permissions { nft-id: nft-id, verifier: verifier }))
              (err ERR-ALREADY-GRANTED))
    (map-set permissions
      { nft-id: nft-id, verifier: verifier }
      { owner: sender, expiry: expiry, created-at: block-height })
    (var-set nonce (+ (var-get nonce) u1))
    (ok true)
  )
)

(define-public (grant-batch-permissions
    (entries (list 50 { nft-id: uint, verifier: principal, expiry: uint }))
    (owner-proof principal))
  (let ((sender tx-sender))
    (asserts! (is-eq sender owner-proof) (err ERR-NOT-AUTHORIZED))
    (fold ok
      (map (lambda (entry)
             (let ((nft-id (get nft-id entry))
                   (verifier (get verifier entry))
                   (expiry (get expiry entry)))
               (asserts! (> nft-id u0) (err ERR-INVALID-NFT-ID))
               (asserts! (valid-expiry expiry) (err ERR-INVALID-EXPIRY))
               (asserts! (is-none (map-get? permissions { nft-id: nft-id, verifier: verifier }))
                         (err ERR-ALREADY-GRANTED))
               (map-set permissions
                 { nft-id: nft-id, verifier: verifier }
                 { owner: sender, expiry: expiry, created-at: block-height })
               (ok true)))
           entries)
      (ok true)))
)

(define-public (revoke-permission (nft-id uint) (verifier principal))
  (let ((sender tx-sender)
        (existing (map-get? permissions { nft-id: nft-id, verifier: verifier })))
    (asserts! (is-some existing) (err ERR-NO-PERMISSION))
    (let ((perm (unwrap! existing (err ERR-NO-PERMISSION))))
      (asserts! (is-eq (get owner perm) sender) (err ERR-NOT-AUTHORIZED))
      (map-delete permissions { nft-id: nft-id, verifier: verifier })
      (map-set revoked-permissions
        { nft-id: nft-id, verifier: verifier }
        block-height)
      (var-set nonce (+ (var-get nonce) u1))
      (ok true)))
)

(define-public (revoke-all-for-nft (nft-id uint))
  (let ((sender tx-sender))
    (fold ok
      (map (lambda (key)
             (let ((verifier (get verifier key)))
               (match (map-get? permissions { nft-id: nft-id, verifier: verifier })
                 perm (if (is-eq (get owner perm) sender)
                          (begin
                            (map-delete permissions { nft-id: nft-id, verifier: verifier })
                            (map-set revoked-permissions
                              { nft-id: nft-id, verifier: verifier }
                              block-height)
                            (ok true))
                          (err ERR-NOT-AUTHORIZED))
                 (ok true))))
           (filter (lambda (k) (is-eq (get nft-id k) nft-id))
                   (as-max-len? (map-keys permissions) u1000)))
      (ok true)))
)

(define-public (extend-permission
    (nft-id uint)
    (verifier principal)
    (new-expiry uint))
  (let ((existing (map-get? permissions { nft-id: nft-id, verifier: verifier })))
    (asserts! (is-some existing) (err ERR-NO-PERMISSION))
    (let ((perm (unwrap! existing (err ERR-NO-PERMISSION))))
      (asserts! (is-eq (get owner perm) tx-sender) (err ERR-NOT-AUTHORIZED))
      (asserts! (valid-expiry new-expiry) (err ERR-INVALID-EXPIRY))
      (asserts! (> new-expiry (get expiry perm)) (err ERR-INVALID-EXPIRY))
      (map-set permissions
        { nft-id: nft-id, verifier: verifier }
        (merge perm { expiry: new-expiry }))
      (var-set nonce (+ (var-get nonce) u1))
      (ok true))))