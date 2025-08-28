# Hyperdrive Crowdfund UI (Deploy + Test)

A browser UI to *deploy* and *exercise* your Algorand crowdfunding contract,
mirroring your Python scripts:

- **Deploy**: Create ASA, Create App (with compiled TEAL), then run the setup
  group (2% deposit → `AppCall("setup")` → seed ASA transfer).
- **Test**: Opt-in App/ASA, Contribute (group), Claim (investor), Withdraw
  (creator → pays 2% to admin), Close Vault.

## Quick start

```bash
npm i
cp .env.example .env
# Edit .env for your TestNet endpoint and (optional) admin address and artifacts URL
npm run dev
```

## Artifacts
This UI needs the **TEAL program bytes** of your contract. You can:
1) Paste **TEAL source** into the Deploy panel; we will call `algod.compile`.
2) Paste **base64-compiled** program bytes.
3) Point to `VITE_ARTIFACTS_URL` that returns JSON with either TEAL or b64.

## Notes
- No server is required; everything runs in the browser with wallet signing.
- Ensure your connected account is the **Creator** when deploying.
- Global schema is set to 9 uints + 2 byte slices, local schema 1 uint.
- Deadline rounds = now + `days × 20000` (same constant as your Python script).
