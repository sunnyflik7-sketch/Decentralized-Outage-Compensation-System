(define-trait ft-trait
  (
    (transfer (principal uint principal (optional (buff 34))) (response bool uint))
    (get-balance (principal) (response uint uint))
    (get-total-supply () (response uint uint))
    (mint (uint principal) (response bool uint))
    (burn (uint principal) (response bool uint))
  )
)

(define-fungible-token comp u1000000000)

(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INSUFFICIENT-BALANCE u101)
(define-constant ERR-LOCKED u102)
(define-constant ERR-MINT-PAUSED u103)
(define-constant ERR-INVALID-AMOUNT u104)
(define-constant ERR-ALREADY-LOCKED u105)
(define-constant ERR-INVALID-TIMESTAMP u106)

(define-data-var admin principal tx-sender)
(define-data-var total-supply uint u0)
(define-data-var mint-paused bool false)
(define-data-var token-lock principal (as-contract tx-sender))
(define-data-var lock-timestamp uint u0)
(define-data-var lock-duration uint u0)

(define-map allowances { owner: principal, spender: principal } uint)
(define-map locked-balances principal { amount: uint, unlock-height: uint })

(define-read-only (get-balance (account principal))
  (ok (- (ft-get-balance comp account) (get-locked-balance account)))
)

(define-read-only (get-total-supply)
  (ok (var-get total-supply))
)

(define-read-only (get-allowance (owner principal) (spender principal))
  (ok (default-to u0 (map-get? allowances { owner: owner, spender: spender })))
)

(define-read-only (get-locked-balance (account principal))
  (match (map-get? locked-balances account)
    entry (if (<= block-height (get unlock-height entry)) (get amount entry) u0)
    u0
  )
)

(define-read-only (is-minting-paused)
  (ok (var-get mint-paused))
)

(define-read-only (get-lock-details)
  (ok { lock: (var-get token-lock), timestamp: (var-get lock-timestamp), duration: (var-get lock-duration) })
)

(define-private (validate-amount (amount uint))
  (if (> amount u0) (ok true) (err ERR-INVALID-AMOUNT))
)

(define-private (validate-timestamp (ts uint))
  (if (>= ts block-height) (ok true) (err ERR-INVALID-TIMESTAMP))
)

(define-private (is-admin)
  (is-eq tx-sender (var-get admin))
)

(define-public (transfer (recipient principal) (amount uint) (memo (optional (buff 34))))
  (let ((available-balance (- (ft-get-balance comp tx-sender) (get-locked-balance tx-sender))))
    (try! (validate-amount amount))
    (if (>= available-balance amount)
      (begin
        (try! (ft-transfer? comp amount tx-sender recipient))
        (ok true)
      )
      (err ERR-INSUFFICIENT-BALANCE)
    )
  )
)

(define-public (approve (spender principal) (amount uint))
  (begin
    (try! (validate-amount amount))
    (map-set allowances { owner: tx-sender, spender: spender } amount)
    (ok true)
  )
)

(define-public (transfer-from (owner principal) (recipient principal) (amount uint))
  (let ((allowance (default-to u0 (map-get? allowances { owner: owner, spender: tx-sender }))))
    (try! (validate-amount amount))
    (if (and (>= allowance amount) (>= (- (ft-get-balance comp owner) (get-locked-balance owner)) amount))
      (begin
        (try! (ft-transfer? comp amount owner recipient))
        (map-set allowances { owner: owner, spender: tx-sender } (- allowance amount))
        (ok true)
      )
      (err ERR-INSUFFICIENT-BALANCE)
    )
  )
)

(define-public (mint (amount uint) (recipient principal))
  (begin
    (asserts! (is-admin) (err ERR-NOT-AUTHORIZED))
    (asserts! (not (var-get mint-paused)) (err ERR-MINT-PAUSED))
    (try! (validate-amount amount))
    (try! (ft-mint? comp amount recipient))
    (var-set total-supply (+ (var-get total-supply) amount))
    (ok true)
  )
)

(define-public (burn (amount uint) (owner principal))
  (begin
    (asserts! (is-admin) (err ERR-NOT-AUTHORIZED))
    (try! (validate-amount amount))
    (if (>= (- (ft-get-balance comp owner) (get-locked-balance owner)) amount)
      (begin
        (try! (ft-burn? comp amount owner))
        (var-set total-supply (- (var-get total-supply) amount))
        (ok true)
      )
      (err ERR-INSUFFICIENT-BALANCE)
    )
  )
)

(define-public (pause-minting (paused bool))
  (begin
    (asserts! (is-admin) (err ERR-NOT-AUTHORIZED))
    (var-set mint-paused paused)
    (ok true)
  )
)

(define-public (lock-tokens (amount uint) (duration uint))
  (begin
    (try! (validate-amount amount))
    (asserts! (is-none (map-get? locked-balances tx-sender)) (err ERR-ALREADY-LOCKED))
    (if (>= (ft-get-balance comp tx-sender) amount)
      (begin
        (map-set locked-balances tx-sender { amount: amount, unlock-height: (+ block-height duration) })
        (ok true)
      )
      (err ERR-INSUFFICIENT-BALANCE)
    )
  )
)

(define-public (unlock-tokens)
  (match (map-get? locked-balances tx-sender)
    entry
    (if (>= block-height (get unlock-height entry))
      (begin
        (map-delete locked-balances tx-sender)
        (ok true)
      )
      (err ERR-LOCKED)
    )
    (err ERR-INSUFFICIENT-BALANCE)
  )
)

(define-public (set-token-lock (new-lock principal) (timestamp uint) (duration uint))
  (begin
    (asserts! (is-admin) (err ERR-NOT-AUTHORIZED))
    (try! (validate-timestamp timestamp))
    (var-set token-lock new-lock)
    (var-set lock-timestamp timestamp)
    (var-set lock-duration duration)
    (ok true)
  )
)

(define-public (set-admin (new-admin principal))
  (begin
    (asserts! (is-admin) (err ERR-NOT-AUTHORIZED))
    (var-set admin new-admin)
    (ok true)
  )
)