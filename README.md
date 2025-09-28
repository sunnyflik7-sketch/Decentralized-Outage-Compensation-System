# Decentralized Outage Compensation System (DOCS)

## Overview

The Decentralized Outage Compensation System (DOCS) is a Web3 project built on the Stacks blockchain using Clarity smart contracts. It addresses real-world problems in service industries like telecommunications, utilities (e.g., internet, electricity, water), and cloud services, where outages frequently occur, leading to customer frustration, delayed refunds, and lack of transparency in compensation processes.

### Real-World Problems Solved
- **Delayed or Denied Compensations**: Traditional systems rely on centralized customer service, often resulting in bureaucratic delays, disputes, or outright denials of refunds. DOCS automates claims via smart contracts, ensuring transparent and immutable processing.
- **Lack of Verification Trust**: Customers may exaggerate claims, while providers may underpay. DOCS uses decentralized oracles and technician verifications to validate outages fairly.
- **Inefficient Technician Dispatch**: For issues requiring in-person visits (e.g., hardware failures), coordination is costly and slow. DOCS incentivizes a network of certified technicians with tokenized rewards.
- **Fraud and Centralization Risks**: By tokenizing refunds as fungible tokens (e.g., COMP tokens), claims become verifiable on-chain, reducing fraud. Virtual claims (e.g., software-based outages) are handled automatically via oracles, while physical ones involve staked technicians.
- **Economic Incentives**: Users, providers, and technicians are aligned through staking, slashing, and rewards, fostering a self-sustaining ecosystem.

The system works as follows:
1. Service providers register outages or users report them.
2. Users submit claims (virtual or in-person).
3. Claims are verified (via oracle for virtual, technician for in-person).
4. Valid claims mint tokenized refunds (COMP tokens), redeemable for fiat or services.
5. Governance allows community updates.

DOCS involves 7 core smart contracts in Clarity, ensuring modularity, security, and scalability on Stacks (leveraging Bitcoin's security).

## Tech Stack
- **Blockchain**: Stacks (STX) for smart contracts, secured by Bitcoin.
- **Language**: Clarity (functional, predictable, no reentrancy risks).
- **Tokens**: Fungible Token (FT) standard for COMP refunds; SIP-010 compliant.
- **Deployment**: Use Stacks CLI for deployment to testnet/mainnet.
- **Frontend Integration**: Not included here; suggest React + Stacks.js for UI (e.g., claim submission form).

## Smart Contracts
Below are the 7 smart contracts. Each is self-contained with comments. Contracts interact via principal calls and traits (e.g., FT-trait). Deploy in this order: CompensationToken, OutageRegistry, TechnicianRegistry, ClaimContract, VerificationContract, PayoutContract, GovernanceContract.

### 1. CompensationToken.clar
This contract defines the COMP fungible token for refunds.

```clarity
;; CompensationToken.clar
;; Fungible token for outage compensations (SIP-010 compliant).

(define-trait ft-trait
  (
    (transfer (principal uint principal (optional (buff 34))) (response bool uint))
    (get-balance (principal) (response uint uint))
    (get-total-supply () (response uint uint))
    (mint (uint principal) (response bool uint))
    (burn (uint principal) (response bool uint))
  )
)

(define-fungible-token comp u1000000000) ;; Max supply: 1 billion

(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INSUFFICIENT-BALANCE u101)

(define-data-var admin principal tx-sender)
(define-data-var total-supply uint u0)

(define-public (transfer (recipient principal) (amount uint) (memo (optional (buff 34))))
  (if (>= (ft-get-balance comp tx-sender) amount)
    (begin
      (try! (ft-transfer? comp amount tx-sender recipient))
      (ok true)
    )
    (err ERR-INSUFFICIENT-BALANCE)
  )
)

(define-public (get-balance (account principal))
  (ok (ft-get-balance comp account))
)

(define-public (get-total-supply)
  (ok (var-get total-supply))
)

(define-private (mint (amount uint) (recipient principal))
  (if (is-eq tx-sender (var-get admin))
    (begin
      (try! (ft-mint? comp amount recipient))
      (var-set total-supply (+ (var-get total-supply) amount))
      (ok true)
    )
    (err ERR-NOT-AUTHORIZED)
  )
)

(define-private (burn (amount uint) (owner principal))
  (if (is-eq tx-sender (var-get admin))
    (begin
      (try! (ft-burn? comp amount owner))
      (var-set total-supply (- (var-get total-supply) amount))
      (ok true)
    )
    (err ERR-NOT-AUTHORIZED)
  )
)
```

### 2. OutageRegistry.clar
Registers outages by providers or oracles.

```clarity
;; OutageRegistry.clar
;; Registry for outage events.

(define-map outages uint { start-time: uint, end-time: uint, provider: principal, description: (string-ascii 256) })
(define-data-var next-outage-id uint u1)
(define-constant ERR-NOT-AUTHORIZED u100)

(define-data-var admin principal tx-sender)

(define-public (register-outage (start-time uint) (end-time uint) (description (string-ascii 256)))
  (if (is-eq tx-sender (var-get admin)) ;; Or integrate oracle
    (let ((outage-id (var-get next-outage-id)))
      (map-set outages outage-id { start-time: start-time, end-time: end-time, provider: tx-sender, description: description })
      (var-set next-outage-id (+ outage-id u1))
      (ok outage-id)
    )
    (err ERR-NOT-AUTHORIZED)
  )
)

(define-read-only (get-outage (outage-id uint))
  (map-get? outages outage-id)
)
```

### 3. TechnicianRegistry.clar
Registers and stakes technicians for in-person verifications.

```clarity
;; TechnicianRegistry.clar
;; Registry for certified technicians with staking.

(define-map technicians principal { stake: uint, verified-count: uint, rating: uint })
(define-constant MIN-STAKE u1000) ;; In micro-STX
(define-constant ERR-INSUFFICIENT-STAKE u102)
(define-constant ERR-NOT-REGISTERED u103)

(define-public (register-technician (stake-amount uint))
  (if (>= stake-amount MIN-STAKE)
    (begin
      (try! (stx-transfer? stake-amount tx-sender (as-contract tx-sender)))
      (map-set technicians tx-sender { stake: stake-amount, verified-count: u0, rating: u100 })
      (ok true)
    )
    (err ERR-INSUFFICIENT-STAKE)
  )
)

(define-public (slash-technician (tech principal) (amount uint))
  (match (map-get? technicians tech)
    entry
    (if (>= (get stake entry) amount)
      (begin
        (as-contract (try! (stx-transfer? amount tx-sender tech))) ;; Return to sender? Or burn.
        (map-set technicians tech (merge entry { stake: (- (get stake entry) amount) }))
        (ok true)
      )
      (err ERR-INSUFFICIENT-STAKE)
    )
    (err ERR-NOT-REGISTERED)
  )
)

(define-read-only (get-technician (tech principal))
  (map-get? technicians tech)
)
```

### 4. ClaimContract.clar
Handles claim submissions by users.

```clarity
;; ClaimContract.clar
;; User claim submission for virtual or in-person.

(use-trait ft-trait .CompensationToken.ft-trait)

(define-map claims uint { user: principal, outage-id: uint, type: (string-ascii 10), amount: uint, status: (string-ascii 20) })
(define-data-var next-claim-id uint u1)
(define-constant TYPE-VIRTUAL "virtual")
(define-constant TYPE-IN-PERSON "in-person")
(define-constant STATUS-PENDING "pending")
(define-constant ERR-INVALID-TYPE u104)

(define-public (submit-claim (outage-id uint) (claim-type (string-ascii 10)) (amount uint))
  (if (or (is-eq claim-type TYPE-VIRTUAL) (is-eq claim-type TYPE-IN-PERSON))
    (let ((claim-id (var-get next-claim-id)))
      (map-set claims claim-id { user: tx-sender, outage-id: outage-id, type: claim-type, amount: amount, status: STATUS-PENDING })
      (var-set next-claim-id (+ claim-id u1))
      (ok claim-id)
    )
    (err ERR-INVALID-TYPE)
  )
)

(define-read-only (get-claim (claim-id uint))
  (map-get? claims claim-id)
)
```

### 5. VerificationContract.clar
Verifies claims (oracle for virtual, technician for in-person).

```clarity
;; VerificationContract.clar
;; Verification logic.

(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant STATUS-VERIFIED "verified")
(define-constant STATUS-REJECTED "rejected")

(define-data-var oracle principal tx-sender) ;; Set to oracle principal

(define-public (verify-claim (claim-id uint) (is-valid bool) (tech principal))
  (match (map-get? .ClaimContract.claims claim-id)
    claim
    (if (is-eq (get type claim) .ClaimContract.TYPE-VIRTUAL)
      (if (is-eq tx-sender (var-get oracle))
        (begin
          (map-set .ClaimContract.claims claim-id (merge claim { status: (if is-valid STATUS-VERIFIED STATUS-REJECTED) }))
          (ok true)
        )
        (err ERR-NOT-AUTHORIZED)
      )
      (match (map-get? .TechnicianRegistry.technicians tech)
        entry
        (if (is-eq tx-sender tech)
          (begin
            (map-set .ClaimContract.claims claim-id (merge claim { status: (if is-valid STATUS-VERIFIED STATUS-REJECTED) }))
            (map-set .TechnicianRegistry.technicians tech (merge entry { verified-count: (+ (get verified-count entry) u1) }))
            (ok true)
          )
          (err ERR-NOT-AUTHORIZED)
        )
        (err .TechnicianRegistry.ERR-NOT-REGISTERED)
      )
    )
    (err .ClaimContract.ERR-INVALID-TYPE) ;; Simplified
  )
)
```

### 6. PayoutContract.clar
Handles token minting and payouts for verified claims.

```clarity
;; PayoutContract.clar
;; Payout refunds as tokens.

(use-trait ft-trait .CompensationToken.ft-trait)

(define-constant ERR-NOT-VERIFIED u105)

(define-public (payout-claim (claim-id uint))
  (match (map-get? .ClaimContract.claims claim-id)
    claim
    (if (is-eq (get status claim) .VerificationContract.STATUS-VERIFIED)
      (begin
        (try! (.CompensationToken.mint (get amount claim) (get user claim)))
        (map-set .ClaimContract.claims claim-id (merge claim { status: "paid" }))
        (ok true)
      )
      (err ERR-NOT-VERIFIED)
    )
    (err .ClaimContract.ERR-INVALID-TYPE)
  )
)
```

### 7. GovernanceContract.clar
DAO-like governance for updates (e.g., set oracle, admin).

```clarity
;; GovernanceContract.clar
;; Governance for system updates.

(define-map proposals uint { proposer: principal, description: (string-ascii 256), votes-for: uint, votes-against: uint, executed: bool })
(define-data-var next-proposal-id uint u1)
(define-constant QUORUM u1000) ;; Min votes needed
(define-constant ERR-QUORUM-NOT-MET u106)

(define-public (create-proposal (description (string-ascii 256)))
  (let ((prop-id (var-get next-proposal-id)))
    (map-set proposals prop-id { proposer: tx-sender, description: description, votes-for: u0, votes-against: u0, executed: false })
    (var-set next-proposal-id (+ prop-id u1))
    (ok prop-id)
  )
)

(define-public (vote (prop-id uint) (in-favor bool))
  (match (map-get? proposals prop-id)
    prop
    (if (not (get executed prop))
      (begin
        (map-set proposals prop-id (merge prop { votes-for: (if in-favor (+ (get votes-for prop) u1) (get votes-for prop)), votes-against: (if in-favor (get votes-against prop) (+ (get votes-against prop) u1)) }))
        (ok true)
      )
      (err ERR-QUORUM-NOT-MET) ;; Already executed
    )
    (err ERR-QUORUM-NOT-MET)
  )
)

(define-public (execute-proposal (prop-id uint))
  (match (map-get? proposals prop-id)
    prop
    (if (and (> (+ (get votes-for prop) (get votes-against prop)) QUORUM) (> (get votes-for prop) (get votes-against prop)) (not (get executed prop)))
      (begin
        (map-set proposals prop-id (merge prop { executed: true }))
        ;; Execute logic here, e.g., set admin in other contracts via calls.
        (ok true)
      )
      (err ERR-QUORUM-NOT-MET)
    )
    (err ERR-QUORUM-NOT-MET)
  )
)
```

## Deployment Instructions
1. Install Stacks CLI: `npm install -g @stacks/cli`
2. Create a new project: `stx new docs-project`
3. Add each `.clar` file to `/contracts/`.
4. Deploy to testnet: `stx deploy CompensationToken.clar --testnet` (repeat for each).
5. Set admins/oracles post-deployment via contract calls.

## Usage Example
- Provider registers outage.
- User submits claim.
- For virtual: Oracle verifies.
- For in-person: Technician verifies (earns reward from stake pool).
- Verified claim triggers payout in COMP tokens.
- Users can transfer/redeem COMP.

## Security Notes
- Clarity's design prevents reentrancy and overflows.
- Audit recommended before mainnet.
- Oracles should be decentralized (e.g., integrate Chainlink on Stacks if available).

## Contributing
Fork and PR improvements. Focus on enhancing verification logic or integrating more traits.

## License
MIT License.