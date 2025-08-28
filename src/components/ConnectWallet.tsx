import { useWallet, Wallet, WalletId } from '@txnlab/use-wallet-react'
import Account from './Account'

const ConnectWallet = () => {
  const { wallets, activeAddress } = useWallet()

  const isKmd = (wallet: Wallet) => wallet.id === WalletId.KMD

  return (
    <div className="card">
      <div className="row" style={{justifyContent:'space-between'}}>
        <h3>Wallet</h3>
        <small className="muted">Powered by use-wallet</small>
      </div>
      {activeAddress ? (
        <div className="col">
          <Account />
          <div className="row">
            <DisconnectBtn />
          </div>
        </div>
      ) : (
        <div className="grid2">
          {wallets?.map((wallet) => (
            <button
              key={`provider-${wallet.id}`}
              onClick={() => wallet.connect()}
              title={wallet.metadata.name}
            >
              {!isKmd(wallet) && (
                <img
                  alt={`wallet_icon_${wallet.id}`}
                  src={wallet.metadata.icon}
                  style={{ objectFit: 'contain', width: '22px', height: '22px', verticalAlign: 'middle', marginRight: 8 }}
                />
              )}
              <span>{isKmd(wallet) ? 'LocalNet Wallet' : wallet.metadata.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function DisconnectBtn() {
  const { wallets } = useWallet()
  return (
    <button
      className="warn"
      onClick={async () => {
        if (!wallets) return
        const activeWallet = wallets.find((w) => w.isActive)
        if (activeWallet) await activeWallet.disconnect()
        else {
          localStorage.removeItem('@txnlab/use-wallet:v3')
          window.location.reload()
        }
      }}
    >
      Logout
    </button>
  )
}

export default ConnectWallet
