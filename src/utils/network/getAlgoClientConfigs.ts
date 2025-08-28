export function getAlgodConfigFromViteEnvironment() {
  const server = import.meta.env.VITE_ALGOD_SERVER || 'https://testnet-api.algonode.cloud'
  const token = import.meta.env.VITE_ALGOD_TOKEN || ''
  const port = import.meta.env.VITE_ALGOD_PORT || ''
  const header = import.meta.env.VITE_ALGOD_HEADER || 'X-Algo-API-Token'
  const network = (import.meta.env.VITE_NETWORK || 'TESTNET').toUpperCase()
  return { server, token, port, header, network }
}
