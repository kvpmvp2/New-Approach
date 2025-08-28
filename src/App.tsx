import { getAlgod } from '@/chain/clients'
import ConnectWallet from '@/components/ConnectWallet'
import Deploy from '@/features/Deploy'
import algosdk from 'algosdk'
import React from 'react'
import { WalletProvider, getDefaultProviders, NetworkId, useWallet } from '@txnlab/use-wallet-react'

type Form = {
  appId: string
  appAddress: string
  asaId: string
  goalMicro: string
  adminAddr: string
  contributionAlgos: string
}

function enc(str: string) { return new TextEncoder().encode(str) }

function AppInner() {
  const algod = React.useMemo(() => getAlgod(), [])
  const { activeAddress, signTransactions, sendTransactions } = useWallet()
  const [f, setF] = React.useState<Form>({
    appId: '', appAddress: '', asaId: '', goalMicro: '', adminAddr: (import.meta.env.VITE_DEFAULT_ADMIN_ADDR || ''), contributionAlgos: '1'
  })
  const [log, setLog] = React.useState<string>('')
  const [balances, setBalances] = React.useState<any>(null)

  function logln(s: string) { setLog(prev => prev + s + '\n') }

  async function refreshBalances() {
    try {
      const data: any = {}
      if (f.appAddress) data.app = await algod.accountInformation(f.appAddress).do()
      if (activeAddress) data.me = await algod.accountInformation(activeAddress).do()
      setBalances(data)
    } catch (e) {
      console.error(e)
    }
  }

  function parseNumbers() {
    const appId = Number(f.appId)
    const asaId = Number(f.asaId)
    const goal = Number(f.goalMicro)
    if (!Number.isFinite(appId) || !Number.isFinite(asaId)) throw new Error('Invalid App ID or ASA ID')
    return { appId, asaId, goal }
  }

  async function optInApp() {
    const { appId } = parseNumbers()
    if (!activeAddress) throw new Error('Connect a wallet')
    const sp = await algod.getTransactionParams().do()
    const tx = algosdk.makeApplicationOptInTxnFromObject({ from: activeAddress, appIndex: appId, suggestedParams: sp })
    const [{ txID }] = await signAndSend([tx])
    logln('Opt-in app tx: ' + txID)
    await refreshBalances()
  }

  async function optInAsa() {
    const { asaId } = parseNumbers()
    if (!activeAddress) throw new Error('Connect a wallet')
    const sp = await algod.getTransactionParams().do()
    const tx = algosdk.makeAssetTransferTxnWithSuggestedParamsFromObject({ from: activeAddress, to: activeAddress, assetIndex: asaId, amount: 0, suggestedParams: sp })
    const [{ txID }] = await signAndSend([tx])
    logln('Opt-in ASA tx: ' + txID)
    await refreshBalances()
  }

  async function contribute() {
    const { appId } = parseNumbers()
    if (!activeAddress) throw new Error('Connect a wallet')
    if (!f.appAddress) throw new Error('App address required')
    const amtAlgo = Number(f.contributionAlgos || '0')
    if (!Number.isFinite(amtAlgo) || amtAlgo <= 0) throw new Error('Enter a positive ALGO amount')

    const sp1 = await algod.getTransactionParams().do()
    sp1.flatFee = true; sp1.fee = 1000
    const call = algosdk.makeApplicationNoOpTxnFromObject({ from: activeAddress, appIndex: appId, appArgs: [enc('contribute')], suggestedParams: sp1 })

    const sp2 = await algod.getTransactionParams().do()
    const pay = algosdk.makePaymentTxnWithSuggestedParamsFromObject({ from: activeAddress, to: f.appAddress, amount: Math.round(amtAlgo*1_000_000), suggestedParams: sp2 })

    algosdk.assignGroupID([call, pay])
    const res = await signAndSend([call, pay])
    logln('Contribute group txids: ' + res.map(r=>r.txID).join(', '))
    await refreshBalances()
  }

  async function claim() {
    const { appId, asaId } = parseNumbers()
    if (!activeAddress) throw new Error('Connect a wallet')
    const sp = await algod.getTransactionParams().do()
    sp.flatFee = true; sp.fee = 3000
    const call = algosdk.makeApplicationNoOpTxnFromObject({
      from: activeAddress,
      appIndex: appId,
      appArgs: [enc('claim')],
      suggestedParams: sp,
      foreignAssets: [asaId],
    })
    const [{ txID }] = await signAndSend([call])
    logln('Claim tx: ' + txID)
    await refreshBalances()
  }

  async function withdraw() {
    const { appId } = parseNumbers()
    if (!activeAddress) throw new Error('Connect as CREATOR address')
    if (!f.adminAddr) throw new Error('Admin address is required (to receive 2% fee)')
    const sp = await algod.getTransactionParams().do()
    sp.flatFee = true; sp.fee = 6000
    const call = algosdk.makeApplicationNoOpTxnFromObject({
      from: activeAddress,
      appIndex: appId,
      appArgs: [enc('withdraw')],
      suggestedParams: sp,
      accounts: [f.adminAddr],
    })
    const [{ txID }] = await signAndSend([call])
    logln('Withdraw tx: ' + txID + ' (sets KEY_FEE_PAID=1 in app)')
    await refreshBalances()
  }

  async function closeVault() {
    const { appId, asaId } = parseNumbers()
    if (!activeAddress) throw new Error('Connect as CREATOR address')
    if (!f.appAddress) throw new Error('App address required in Accounts[]')
    const sp = await algod.getTransactionParams().do()
    sp.flatFee = true; sp.fee = 4000
    const call = algosdk.makeApplicationNoOpTxnFromObject({
      from: activeAddress,
      appIndex: appId,
      appArgs: [enc('close_vault')],
      suggestedParams: sp,
      accounts: [f.appAddress],
      foreignAssets: [asaId],
    })
    const [{ txID }] = await signAndSend([call])
    logln('close_vault tx: ' + txID)
    await refreshBalances()
  }

  async function signAndSend(txns: algosdk.Transaction[]) {
    const toSign = txns.map(t => algosdk.encodeUnsignedTransaction(t))
    const signed = await signTransactions(toSign)
    const res = await sendTransactions(signed, { waitForConfirmation: true, suppressAlgodSendThrow: false })
    const txids = Array.isArray(res) ? res.map((r:any)=>r.txId || r.txID || r.txid) : [res.txId || res.txID || res.txid]
    return txids.map((id:string)=>({ txID: id }))
  }

  return (
    <div className="container">
      <div className="card">
        <h3>Contract Inputs</h3>
        <div className="col">
          <div>
            <label>App ID</label>
            <input value={f.appId} onChange={e=>setF({...f, appId: e.target.value})} placeholder="e.g. 12345678" />
          </div>
          <div>
            <label>App Address</label>
            <input value={f.appAddress} onChange={e=>setF({...f, appAddress: e.target.value})} placeholder="Application escrow address" />
          </div>
          <div className="grid2">
            <div>
              <label>ASA ID</label>
              <input value={f.asaId} onChange={e=>setF({...f, asaId: e.target.value})} placeholder="e.g. 99999999" />
            </div>
            <div>
              <label>Goal (µAlgos)</label>
              <input value={f.goalMicro} onChange={e=>setF({...f, goalMicro: e.target.value})} placeholder="e.g. 10000000" />
            </div>
          </div>
          <div>
            <label>Admin Address (for 2% fee)</label>
            <input value={f.adminAddr} onChange={e=>setF({...f, adminAddr: e.target.value})} placeholder="Admin address" />
          </div>
        </div>

        <hr style={{margin:'12px 0', opacity:.2}} />

        <h3>Investor Actions</h3>
        <div className="col">
          <div className="grid2">
            <button onClick={optInApp}>Opt-in App</button>
            <button onClick={optInAsa}>Opt-in ASA</button>
          </div>
          <div className="row">
            <input style={{maxWidth:160}} value={f.contributionAlgos} onChange={e=>setF({...f, contributionAlgos: e.target.value})} />
            <button className="primary" onClick={contribute}>Contribute (ALGO)</button>
            <button onClick={claim}>Claim ASA</button>
          </div>
        </div>

        <hr style={{margin:'12px 0', opacity:.2}} />

        <h3>Creator Actions</h3>
        <div className="row">
          <button onClick={withdraw}>Withdraw</button>
          <button onClick={closeVault}>Close Vault</button>
        </div>
      </div>

      <div className="col">
        <ConnectWallet />
        <Deploy onDeployed={(res)=>{
          setF({
            ...f,
            appId: String(res.appId),
            appAddress: res.appAddress,
            asaId: String(res.asaId),
            goalMicro: String(res.goalMicro),
          })
          setLog(l => l + `\n== Deployed ==\n` + JSON.stringify(res, null, 2) + '\n')
        }} />
        <div className="card">
          <div className="row" style={{justifyContent:'space-between'}}>
            <h3>Balances</h3>
            <button onClick={refreshBalances}>Refresh</button>
          </div>
          <pre className="log">{JSON.stringify(balances, null, 2)}</pre>
        </div>
        <div className="card">
          <h3>Log</h3>
          <pre className="log">{log}</pre>
        </div>
      </div>
    </div>
  )
}

function App() {
  const providers = getDefaultProviders()
  return (
    <WalletProvider providers={providers} defaultNetwork={NetworkId.TESTNET} allowedNetworks={[NetworkId.MAINNET, NetworkId.TESTNET]}>
      <AppInner />
    </WalletProvider>
  )
}

export default App
