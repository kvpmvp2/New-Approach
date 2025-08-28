import algosdk from 'algosdk'
import React from 'react'
import { useWallet } from '@txnlab/use-wallet-react'
import { getAlgod } from '@/chain/clients'

const MIN_FEE = 1000
const ROUNDS_PER_DAY = 20000

function enc(str: string) { return new TextEncoder().encode(str) }
function toU64(n: number) {
  if (!Number.isFinite(n) || n < 0) throw new Error('u64 must be non-negative finite')
  const buf = new ArrayBuffer(8); const view = new DataView(buf)
  const hi = Math.floor(n / 2**32); const lo = n >>> 0
  view.setUint32(0, hi); view.setUint32(4, lo)
  return new Uint8Array(buf)
}
function base64ToBytes(b64: string) {
  const bin = atob(b64)
  const arr = new Uint8Array(bin.length)
  for (let i=0; i<bin.length; i++) arr[i] = bin.charCodeAt(i)
  return arr
}

type ArtifactsMode = 'url' | 'teal' | 'b64'

export default function Deploy({ onDeployed }: { onDeployed: (res: any) => void }) {
  const algod = React.useMemo(()=>getAlgod(), [])
  const { activeAddress, signTransactions, sendTransactions } = useWallet()

  const [mode, setMode] = React.useState<ArtifactsMode>('url')
  const [artifactsUrl, setArtifactsUrl] = React.useState<string>(import.meta.env.VITE_ARTIFACTS_URL || '')
  const [approvalTeal, setApprovalTeal] = React.useState<string>('')
  const [clearTeal, setClearTeal] = React.useState<string>('')
  const [approvalB64, setApprovalB64] = React.useState<string>('')
  const [clearB64, setClearB64] = React.useState<string>('')

  const [goalAlgos, setGoalAlgos] = React.useState<number>(10)
  const [ratePerAlgo, setRatePerAlgo] = React.useState<number>(100)
  const [daysDuration, setDaysDuration] = React.useState<number>(60)
  const [unitName, setUnitName] = React.useState<string>('PRJ')
  const [assetName, setAssetName] = React.useState<string>('ProjectToken')
  const [decimals, setDecimals] = React.useState<number>(0)
  const [adminAddr, setAdminAddr] = React.useState<string>((import.meta.env.VITE_DEFAULT_ADMIN_ADDR || ''))

  const [log, setLog] = React.useState<string>('')

  function logln(s: string) { setLog(prev => prev + s + '\n') }

  async function ensureArtifacts(): Promise<{approval: Uint8Array, clear: Uint8Array}> {
    if (mode === 'url') {
      if (!artifactsUrl) throw new Error('Set VITE_ARTIFACTS_URL or paste artifacts')
      const r = await fetch(artifactsUrl)
      if (!r.ok) throw new Error('Artifacts fetch failed: ' + r.status)
      const j = await r.json()
      if (j.approval_b64 && j.clear_b64) {
        return { approval: base64ToBytes(j.approval_b64), clear: base64ToBytes(j.clear_b64) }
      } else if (j.approval_teal && j.clear_teal) {
        const ac = await algod.compile(j.approval_teal).do()
        const cc = await algod.compile(j.clear_teal).do()
        return { approval: base64ToBytes(ac.result), clear: base64ToBytes(cc.result) }
      } else {
        throw new Error('Artifacts JSON must include approval_b64/clear_b64 or approval_teal/clear_teal')
      }
    } else if (mode === 'teal') {
      if (!approvalTeal || !clearTeal) throw new Error('Paste approval/clear TEAL')
      const ac = await algod.compile(approvalTeal).do()
      const cc = await algod.compile(clearTeal).do()
      return { approval: base64ToBytes(ac.result), clear: base64ToBytes(cc.result) }
    } else {
      if (!approvalB64 || !clearB64) throw new Error('Paste base64 program bytes')
      return { approval: base64ToBytes(approvalB64), clear: base64ToBytes(clearB64) }
    }
  }

  async function signAndSend(txns: algosdk.Transaction[]) {
    const toSign = txns.map(t => algosdk.encodeUnsignedTransaction(t))
    const signed = await signTransactions(toSign)
    const res = await sendTransactions(signed, { waitForConfirmation: true, suppressAlgodSendThrow: false })
    const ids = Array.isArray(res) ? res.map((r:any)=>r.txId || r.txID || r.txid) : [res.txId || res.txID || res.txid]
    return ids
  }

  async function waitFor( txid: string ) {
    let lastRound = (await algod.status().do())['last-round']
    for (let i=0;i<60;i++) {
      const p = await algod.pendingTransactionInformation(txid).do()
      if (p['pool-error']) throw new Error('Pool error: ' + p['pool-error'])
      if (p['confirmed-round'] && p['confirmed-round'] > 0) return p
      lastRound += 1
      await algod.statusAfterBlock(lastRound).do()
    }
    throw new Error('Timeout waiting for confirmation')
  }

  async function deploy() {
    try {
      if (!activeAddress) throw new Error('Connect a wallet (creator)')
      if (!adminAddr) throw new Error('Admin address is required')

      const { approval, clear } = await ensureArtifacts()
      const goalMicro = Math.round(goalAlgos * 1_000_000)
      const tokensExpected = Math.round(goalAlgos * ratePerAlgo)
      const depositAmt = Math.floor(goalMicro * 2 / 100)

      // Create ASA
      const sp1 = await algod.getTransactionParams().do()
      sp1.flatFee = true; sp1.fee = MIN_FEE
      const atxn = algosdk.makeAssetCreateTxnWithSuggestedParamsFromObject({
        from: activeAddress,
        total: tokensExpected,
        defaultFrozen: false,
        unitName,
        assetName,
        manager: activeAddress,
        reserve: activeAddress,
        freeze: undefined,
        clawback: undefined,
        decimals,
        suggestedParams: sp1,
      })
      const [assetTxId] = await signAndSend([atxn])
      logln('ASA create tx: ' + assetTxId)
      const assetPending = await waitFor(assetTxId)
      const asaId = assetPending['asset-index']
      if (!asaId) throw new Error('No asset-index in pending tx')

      // Create App
      const status = await algod.status().do()
      const nowRound = status['last-round']
      const deadlineRound = nowRound + Math.round(daysDuration * ROUNDS_PER_DAY)

      const spApp = await algod.getTransactionParams().do()
      spApp.flatFee = true; spApp.fee = MIN_FEE
      const appArgs = [
        algosdk.decodeAddress(adminAddr).publicKey,
        toU64(goalMicro),
        toU64(ratePerAlgo),
        toU64(deadlineRound),
      ]

      const appCreate = algosdk.makeApplicationCreateTxnFromObject({
        from: activeAddress,
        approvalProgram: approval,
        clearProgram: clear,
        onComplete: algosdk.OnApplicationComplete.NoOpOC,
        numGlobalByteSlices: 2,
        numGlobalInts: 9,
        numLocalByteSlices: 0,
        numLocalInts: 1,
        appArgs,
        suggestedParams: spApp,
      })
      const [appCreateTxId] = await signAndSend([appCreate])
      logln('App create tx: ' + appCreateTxId)
      const appPending = await waitFor(appCreateTxId)
      const appId = appPending['application-index']
      if (!appId) throw new Error('No application-index in pending tx')
      const appAddress = algosdk.getApplicationAddress(appId)
      logln('App ID: ' + appId + ' App Address: ' + appAddress)

      // Setup group: deposit → setup call → seed tokens
      const spPay = await algod.getTransactionParams().do()
      spPay.flatFee = true; spPay.fee = MIN_FEE
      const payDeposit = algosdk.makePaymentTxnWithSuggestedParamsFromObject({
        from: activeAddress,
        to: appAddress,
        amount: depositAmt,
        suggestedParams: spPay,
      })

      const spSetup = await algod.getTransactionParams().do()
      spSetup.flatFee = true; spSetup.fee = MIN_FEE * 2
      const setupCall = algosdk.makeApplicationNoOpTxnFromObject({
        from: activeAddress,
        appIndex: appId,
        appArgs: [enc('setup'), toU64(asaId)],
        suggestedParams: spSetup,
        foreignAssets: [asaId],
      })

      const spXfer = await algod.getTransactionParams().do()
      spXfer.flatFee = true; spXfer.fee = MIN_FEE
      const seedTokens = algosdk.makeAssetTransferTxnWithSuggestedParamsFromObject({
        from: activeAddress,
        to: appAddress,
        amount: tokensExpected,
        assetIndex: asaId,
        suggestedParams: spXfer,
      })

      algosdk.assignGroupID([payDeposit, setupCall, seedTokens])
      const groupIds = await signAndSend([payDeposit, setupCall, seedTokens])
      logln('Setup group txids: ' + groupIds.join(', '))

      onDeployed({ appId, appAddress, asaId, tokensExpected, goalMicro, depositAmt })
    } catch (e:any) {
      logln('ERROR: ' + (e?.message || String(e)))
      console.error(e)
    }
  }

  return (
    <div className="card">
      <div className="row" style={{justifyContent:'space-between'}}>
        <h3>Deploy Crowdfund</h3>
        <span className="chip">creator-only</span>
      </div>

      <div className="col">
        <div className="grid2">
          <div>
            <label>Goal (ALGO)</label>
            <input type="number" value={goalAlgos} onChange={e=>setGoalAlgos(Number(e.target.value))} />
          </div>
          <div>
            <label>Rate (tokens / ALGO)</label>
            <input type="number" value={ratePerAlgo} onChange={e=>setRatePerAlgo(Number(e.target.value))} />
          </div>
        </div>

        <div className="grid2">
          <div>
            <label>Duration (days)</label>
            <input type="number" value={daysDuration} onChange={e=>setDaysDuration(Number(e.target.value))} />
          </div>
          <div>
            <label>Admin Address (2% fee recipient)</label>
            <input value={adminAddr} onChange={e=>setAdminAddr(e.target.value)} placeholder="..." />
          </div>
        </div>

        <div className="grid2">
          <div>
            <label>ASA Unit Name</label>
            <input value={unitName} onChange={e=>setUnitName(e.target.value)} />
          </div>
          <div>
            <label>ASA Asset Name</label>
            <input value={assetName} onChange={e=>setAssetName(e.target.value)} />
          </div>
        </div>

        <div className="grid2">
          <div>
            <label>ASA Decimals</label>
            <input type="number" value={decimals} onChange={e=>setDecimals(Number(e.target.value))} />
          </div>
          <div>
            <label>Artifacts Mode</label>
            <select value={mode} onChange={e=>setMode(e.target.value as ArtifactsMode)}>
              <option value="url">Fetch from URL (.env VITE_ARTIFACTS_URL)</option>
              <option value="teal">Paste TEAL source</option>
              <option value="b64">Paste base64 programs</option>
            </select>
          </div>
        </div>

        {mode === 'url' && (
          <div>
            <label>Artifacts URL</label>
            <input value={artifactsUrl} onChange={e=>setArtifactsUrl(e.target.value)} placeholder="https://.../api/contract/artifacts" />
          </div>
        )}

        {mode === 'teal' && (
          <div className="grid2">
            <div>
              <label>Approval TEAL</label>
              <textarea className="code" value={approvalTeal} onChange={e=>setApprovalTeal(e.target.value)} placeholder="// teal code..." />
            </div>
            <div>
              <label>Clear TEAL</label>
              <textarea className="code" value={clearTeal} onChange={e=>setClearTeal(e.target.value)} placeholder="// teal code..." />
            </div>
          </div>
        )}

        {mode === 'b64' && (
          <div className="grid2">
            <div>
              <label>Approval program (base64)</label>
              <textarea className="code" value={approvalB64} onChange={e=>setApprovalB64(e.target.value)} placeholder="base64..." />
            </div>
            <div>
              <label>Clear program (base64)</label>
              <textarea className="code" value={clearB64} onChange={e=>setClearB64(e.target.value)} placeholder="base64..." />
            </div>
          </div>
        )}

        <div className="row">
          <button className="primary" onClick={deploy}>Deploy</button>
        </div>
      </div>

      <div className="col" style={{marginTop:12}}>
        <label>Deploy Log</label>
        <pre className="log">{log}</pre>
      </div>
    </div>
  )
}
