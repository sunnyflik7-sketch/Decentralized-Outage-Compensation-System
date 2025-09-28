(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-OUTAGE-ID u101)
(define-constant ERR-INVALID-CLAIM-TYPE u102)
(define-constant ERR-INVALID-AMOUNT u103)
(define-constant ERR-CLAIM-ALREADY-EXISTS u104)
(define-constant ERR-CLAIM-NOT-FOUND u105)
(define-constant ERR-INVALID-STATUS u106)
(define-constant ERR-INVALID-TIMESTAMP u107)
(define-constant ERR-INSUFFICIENT-BALANCE u108)
(define-constant ERR-OUTAGE-NOT-FOUND u109)
(define-constant ERR-INVALID-VERIFIER u110)
(define-constant STATUS-PENDING "pending")
(define-constant STATUS-VERIFIED "verified")
(define-constant STATUS-REJECTED "rejected")
(define-constant STATUS-PAID "paid")
(define-constant TYPE-VIRTUAL "virtual")
(define-constant TYPE-IN-PERSON "in-person")
(define-constant MAX-CLAIM-AMOUNT u1000000)
(define-constant MIN-CLAIM-AMOUNT u100)

(define-trait ft-trait
  (
    (transfer (principal uint principal (optional (buff 34))) (response bool uint))
    (get-balance (principal) (response uint uint))
    (mint (uint principal) (response bool uint))
  )
)

(define-trait outage-registry-trait
  (
    (get-outage (uint) (response (optional { start-time: uint, end-time: uint, provider: principal, description: (string-ascii 256) }) uint))
  )
)

(define-data-var next-claim-id uint u1)
(define-data-var admin principal tx-sender)
(define-data-var oracle principal tx-sender)
(define-data-var fee-amount uint u500)
(define-data-var max-claims-per-outage uint u1000)

(define-map claims
  uint
  {
    user: principal,
    outage-id: uint,
    type: (string-ascii 10),
    amount: uint,
    status: (string-ascii 20),
    timestamp: uint,
    verifier: (optional principal)
  }
)

(define-map claims-by-user
  { user: principal, outage-id: uint }
  uint
)

(define-read-only (get-claim (claim-id uint))
  (map-get? claims claim-id)
)

(define-read-only (get-claim-by-user (user principal) (outage-id uint))
  (map-get? claims-by-user { user: user, outage-id: outage-id })
)

(define-read-only (get-fee-amount)
  (ok (var-get fee-amount))
)

(define-read-only (get-max-claims-per-outage)
  (ok (var-get max-claims-per-outage))
)

(define-private (validate-claim-type (claim-type (string-ascii 10)))
  (if (or (is-eq claim-type TYPE-VIRTUAL) (is-eq claim-type TYPE-IN-PERSON))
    (ok true)
    (err ERR-INVALID-CLAIM-TYPE)
  )
)

(define-private (validate-amount (amount uint))
  (if (and (>= amount MIN-CLAIM-AMOUNT) (<= amount MAX-CLAIM-AMOUNT))
    (ok true)
    (err ERR-INVALID-AMOUNT)
  )
)

(define-private (validate-timestamp (ts uint))
  (if (>= ts block-height)
    (ok true)
    (err ERR-INVALID-TIMESTAMP)
  )
)

(define-private (validate-outage (outage-id uint) (outage-registry <outage-registry-trait>))
  (match (contract-call? outage-registry get-outage outage-id)
    outage (ok true)
    (err ERR-OUTAGE-NOT-FOUND)
  )
)

(define-public (set-fee-amount (new-fee uint))
  (begin
    (asserts! (is-eq tx-sender (var-get admin)) (err ERR-NOT-AUTHORIZED))
    (asserts! (>= new-fee u0) (err ERR-INVALID-AMOUNT))
    (var-set fee-amount new-fee)
    (ok true)
  )
)

(define-public (set-oracle (new-oracle principal))
  (begin
    (asserts! (is-eq tx-sender (var-get admin)) (err ERR-NOT-AUTHORIZED))
    (var-set oracle new-oracle)
    (ok true)
  )
)

(define-public (set-max-claims-per-outage (new-max uint))
  (begin
    (asserts! (is-eq tx-sender (var-get admin)) (err ERR-NOT-AUTHORIZED))
    (asserts! (> new-max u0) (err ERR-INVALID-AMOUNT))
    (var-set max-claims-per-outage new-max)
    (ok true)
  )
)

(define-public (submit-claim
  (outage-id uint)
  (claim-type (string-ascii 10))
  (amount uint)
  (outage-registry <outage-registry-trait>)
)
  (let
    (
      (claim-id (var-get next-claim-id))
      (user tx-sender)
      (current-claims (len (filter-claims-by-outage outage-id)))
    )
    (try! (validate-claim-type claim-type))
    (try! (validate-amount amount))
    (try! (validate-outage outage-id outage-registry))
    (asserts! (< current-claims (var-get max-claims-per-outage)) (err ERR-INVALID-AMOUNT))
    (asserts! (is-none (map-get? claims-by-user { user: user, outage-id: outage-id })) (err ERR-CLAIM-ALREADY-EXISTS))
    (try! (stx-transfer? (var-get fee-amount) user (var-get admin)))
    (map-set claims claim-id
      {
        user: user,
        outage-id: outage-id,
        type: claim-type,
        amount: amount,
        status: STATUS-PENDING,
        timestamp: block-height,
        verifier: none
      }
    )
    (map-set claims-by-user { user: user, outage-id: outage-id } claim-id)
    (var-set next-claim-id (+ claim-id u1))
    (print { event: "claim-submitted", claim-id: claim-id, user: user })
    (ok claim-id)
  )
)

(define-public (update-claim-status
  (claim-id uint)
  (new-status (string-ascii 20))
  (verifier principal)
)
  (let
    (
      (claim (unwrap! (map-get? claims claim-id) (err ERR-CLAIM-NOT-FOUND)))
      (is-oracle (is-eq tx-sender (var-get oracle)))
      (is-technician (is-eq (get type claim) TYPE-IN-PERSON))
    )
    (asserts!
      (or
        (and is-oracle (is-eq (get type claim) TYPE-VIRTUAL))
        (and is-technician (is-eq tx-sender verifier))
      )
      (err ERR-INVALID-VERIFIER)
    )
    (asserts!
      (or
        (is-eq new-status STATUS-VERIFIED)
        (is-eq new-status STATUS-REJECTED)
      )
      (err ERR-INVALID-STATUS)
    )
    (map-set claims claim-id
      (merge claim
        {
          status: new-status,
          verifier: (some verifier),
          timestamp: block-height
        }
      )
    )
    (print { event: "claim-status-updated", claim-id: claim-id, status: new-status })
    (ok true)
  )
)

(define-private (filter-claims-by-outage (outage-id uint))
  (filter
    (lambda (claim-id)
      (match (map-get? claims claim-id)
        claim (is-eq (get outage-id claim) outage-id)
        false
      )
    )
    (list u1 u2 u3 u4 u5 u6 u7 u8 u9 u10 u11 u12 u13 u14 u15 u16 u17 u18 u19 u20
          u21 u22 u23 u24 u25 u26 u27 u28 u29 u30 u31 u32 u33 u34 u35 u36 u37 u38 u39 u40
          u41 u42 u43 u44 u45 u46 u47 u48 u49 u50 u51 u52 u53 u54 u55 u56 u57 u58 u59 u60
          u61 u62 u63 u64 u65 u66 u67 u68 u69 u70 u71 u72 u73 u74 u75 u76 u77 u78 u79 u80
          u81 u82 u83 u84 u85 u86 u87 u88 u89 u90 u91 u92 u93 u94 u95 u96 u97 u98 u99 u100)
  )
)