;; VerificationContract.clar

(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-CLAIM-ID u200)
(define-constant ERR-CLAIM-NOT-FOUND u201)
(define-constant ERR-INVALID-CLAIM-TYPE u202)
(define-constant ERR-ORACLE-NOT-SET u203)
(define-constant ERR-TECHNICIAN-NOT-REGISTERED u204)
(define-constant ERR-INVALID-VERIFICATION u205)
(define-constant ERR-CLAIM-ALREADY-VERIFIED u206)
(define-constant ERR-INVALID-TIMESTAMP u207)
(define-constant ERR-VERIFICATION-FEE-INSUFFICIENT u208)
(define-constant ERR-MAX-VERIFICATIONS-EXCEEDED u209)
(define-constant ERR-INVALID-PENALTY u210)
(define-constant ERR-INVALID-THRESHOLD u211)
(define-constant ERR-ORACLE-DUPLICATE u212)
(define-constant ERR-TECHNICIAN-SLASHED u213)

(define-data-var oracle principal tx-sender)
(define-data-var verification-fee uint u100)
(define-data-var max-verifications uint u1000)
(define-data-var next-verification-id uint u0)
(define-data-var penalty-rate uint u10)
(define-data-var verification-threshold uint u50)

(define-map verifications
  uint
  {
    claim-id: uint,
    verifier: principal,
    is-valid: bool,
    timestamp: uint,
    fee-paid: uint,
    status: (string-ascii 20)
  }
)

(define-map oracle-history
  principal
  {
    verifications-count: uint,
    last-verified: uint,
    rating: uint
  }
)

(define-map technician-history
  principal
  {
    verifications-count: uint,
    successful-count: uint,
    rating: uint,
    stake-locked: uint
  }
)

(define-map claim-verification-status
  uint
  {
    verified: bool,
    verifier-type: (string-ascii 10),
    final-status: (string-ascii 20)
  }
)

;; Read-only helpers

(define-read-only (get-verification (id uint))
  (map-get? verifications id)
)

(define-read-only (get-oracle-history (oracle-principal principal))
  (map-get? oracle-history oracle-principal)
)

(define-read-only (get-technician-history (tech-principal principal))
  (map-get? technician-history tech-principal)
)

(define-read-only (get-claim-verification-status (claim-id uint))
  (map-get? claim-verification-status claim-id)
)

(define-read-only (is-claim-verified (claim-id uint))
  (match (map-get? claim-verification-status claim-id)
    status (get verified status)
    false
  )
)

;; Validation helpers

(define-private (validate-claim-id (id uint))
  (if (> id u0)
      (ok true)
      (err ERR-INVALID-CLAIM-ID))
)

(define-private (validate-timestamp (ts uint))
  (if (>= ts block-height)
      (ok true)
      (err ERR-INVALID-TIMESTAMP))
)

(define-private (validate-fee (fee uint))
  (if (>= fee (var-get verification-fee))
      (ok true)
      (err ERR-VERIFICATION-FEE-INSUFFICIENT))
)

(define-private (validate-penalty-rate (rate uint))
  (if (<= rate u100)
      (ok true)
      (err ERR-INVALID-PENALTY))
)

(define-private (validate-threshold (thresh uint))
  (if (and (> thresh u0) (<= thresh u100))
      (ok true)
      (err ERR-INVALID-THRESHOLD))
)

(define-private (validate-verifier-type (vtype (string-ascii 10)))
  (if (or (is-eq vtype "oracle") (is-eq vtype "technician"))
      (ok true)
      (err ERR-INVALID-CLAIM-TYPE))
)

;; Admin setters

(define-public (set-oracle (new-oracle principal))
  (begin
    (asserts! (is-eq tx-sender (var-get oracle)) (err ERR-NOT-AUTHORIZED))
    (asserts! (is-none (map-get? oracle-history new-oracle)) (err ERR-ORACLE-DUPLICATE))
    (var-set oracle new-oracle)
    (map-set oracle-history new-oracle
      {
        verifications-count: u0,
        last-verified: block-height,
        rating: u100
      }
    )
    (ok true)
  )
)

(define-public (set-verification-fee (new-fee uint))
  (begin
    (asserts! (is-eq tx-sender (var-get oracle)) (err ERR-NOT-AUTHORIZED))
    (asserts! (>= new-fee u0) (err ERR-INVALID-UPDATE-PARAM))
    (var-set verification-fee new-fee)
    (ok true)
  )
)

(define-public (set-max-verifications (new-max uint))
  (begin
    (asserts! (is-eq tx-sender (var-get oracle)) (err ERR-NOT-AUTHORIZED))
    (asserts! (> new-max u0) (err ERR-INVALID-MAX-VERIFICATIONS))
    (var-set max-verifications new-max)
    (ok true)
  )
)

(define-public (set-penalty-rate (new-rate uint))
  (begin
    (asserts! (is-eq tx-sender (var-get oracle)) (err ERR-NOT-AUTHORIZED))
    (try! (validate-penalty-rate new-rate))
    (var-set penalty-rate new-rate)
    (ok true)
  )
)

(define-public (set-verification-threshold (new-thresh uint))
  (begin
    (asserts! (is-eq tx-sender (var-get oracle)) (err ERR-NOT-AUTHORIZED))
    (try! (validate-threshold new-thresh))
    (var-set verification-threshold new-thresh)
    (ok true)
  )
)

;; Core actions

(define-public (verify-virtual-claim (claim-id uint) (is-valid bool))
  (let (
        (current-oracle (var-get oracle))
        (next-id (var-get next-verification-id))
        (current-max (var-get max-verifications))
      )
    (asserts! (< next-id current-max) (err ERR-MAX-VERIFICATIONS-EXCEEDED))
    (try! (validate-claim-id claim-id))
    (try! (validate-timestamp block-height))
    (asserts! (is-eq tx-sender current-oracle) (err ERR-NOT-AUTHORIZED))
    (asserts! (not (is-claim-verified claim-id)) (err ERR-CLAIM-ALREADY-VERIFIED))
    (try! (as-contract (stx-transfer? (var-get verification-fee) tx-sender (as-contract tx-sender))))
    (let ((claim-type "virtual"))
      (map-set verifications next-id
        {
          claim-id: claim-id,
          verifier: tx-sender,
          is-valid: is-valid,
          timestamp: block-height,
          fee-paid: (var-get verification-fee),
          status: (if is-valid "approved" "rejected")
        }
      )
      (map-set claim-verification-status claim-id
        {
          verified: true,
          verifier-type: claim-type,
          final-status: (if is-valid "verified" "rejected")
        }
      )
      (match (map-get? oracle-history tx-sender)
        history
          (map-set oracle-history tx-sender
            {
              verifications-count: (+ (get verifications-count history) u1),
              last-verified: block-height,
              rating: (if is-valid (+ (get rating history) u1) (- (get rating history) u1))
            }
          )
        (map-insert oracle-history tx-sender
          {
            verifications-count: u1,
            last-verified: block-height,
            rating: (if is-valid u100 u99)
          }
        )
      )
      (var-set next-verification-id (+ next-id u1))
      (print { event: "virtual-verified", claim-id: claim-id, valid: is-valid })
      (ok next-id)
    )
  )
)

(define-public (verify-in-person-claim (claim-id uint) (is-valid bool))
  (let (
        (next-id (var-get next-verification-id))
        (current-max (var-get max-verifications))
      )
    (asserts! (< next-id current-max) (err ERR-MAX-VERIFICATIONS-EXCEEDED))
    (try! (validate-claim-id claim-id))
    (try! (validate-timestamp block-height))
    (asserts! (not (is-claim-verified claim-id)) (err ERR-CLAIM-ALREADY-VERIFIED))
    (match (contract-call? .TechnicianRegistry.get-technician tx-sender)
      technician
        (begin
          (try! (as-contract (stx-transfer? (var-get verification-fee) tx-sender (as-contract tx-sender))))
          (let ((claim-type "in-person")
                (tech-stake (get stake technician)))
            (if (< tech-stake (var-get verification-fee))
                (err ERR-VERIFICATION-FEE-INSUFFICIENT)
                (begin
                  (if is-valid
                      (contract-call? .TechnicianRegistry.update-technician-reward tx-sender u10)
                      (contract-call? .TechnicianRegistry.slash-technician tx-sender (* (var-get penalty-rate) u1))
                  )
                  (map-set verifications next-id
                    {
                      claim-id: claim-id,
                      verifier: tx-sender,
                      is-valid: is-valid,
                      timestamp: block-height,
                      fee-paid: (var-get verification-fee),
                      status: (if is-valid "approved" "rejected")
                    }
                  )
                  (map-set claim-verification-status claim-id
                    {
                      verified: true,
                      verifier-type: claim-type,
                      final-status: (if is-valid "verified" "rejected")
                    }
                  )
                  (match (map-get? technician-history tx-sender)
                    history
                      (map-set technician-history tx-sender
                        {
                          verifications-count: (+ (get verifications-count history) u1),
                          successful-count: (if is-valid (+ (get successful-count history) u1) (get successful-count history)),
                          rating: (if is-valid (+ (get rating history) u1) (- (get rating history) u1)),
                          stake-locked: tech-stake
                        }
                      )
                    (map-insert technician-history tx-sender
                      {
                        verifications-count: u1,
                        successful-count: (if is-valid u1 u0),
                        rating: (if is-valid u100 u99),
                        stake-locked: tech-stake
                      }
                    )
                  )
                  (var-set next-verification-id (+ next-id u1))
                  (print { event: "in-person-verified", claim-id: claim-id, valid: is-valid })
                  (ok next-id)
                )
            )
          )
        )
      (err ERR-TECHNICIAN-NOT-REGISTERED)
    )
  )
)

(define-public (batch-verify-claims (claim-ids (list 100 uint)) (validities (list 100 bool)))
  (begin
    (asserts! (is-eq (len claim-ids) (len validities)) (err ERR-INVALID-VERIFICATION))
    (fold
      verify-batch-pair
      { verified-count: u0, errors: u0 }
      (zip claim-ids validities)
    )
  )
  where
  (define-private (verify-batch-pair (pair { claim-id: uint, validity: bool }) (acc { verified-count: uint, errors: uint }))
    (let ((cid (get claim-id pair))
          (valid (get validity pair)))
      (if (is-err (if (is-eq tx-sender (var-get oracle))
                      (verify-virtual-claim cid valid)
                      (verify-in-person-claim cid valid)))
          (merge acc { errors: (+ (get errors acc) u1) })
          (merge acc { verified-count: (+ (get verified-count acc) u1) })
      )
    )
  )
)

(define-public (get-verification-count)
  (ok (var-get next-verification-id))
)

(define-public (check-verification-eligibility (verifier principal))
  (ok (or (some (map-get? oracle-history verifier)) (some (map-get? technician-history verifier))))
)