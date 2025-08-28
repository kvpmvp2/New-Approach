import algosdk from 'algosdk'
import { getAlgodConfigFromViteEnvironment } from '@/utils/network/getAlgoClientConfigs'

export function getAlgod() {
  const cfg = getAlgodConfigFromViteEnvironment()
  const headers: Record<string, string> = {}
  if (cfg.token && cfg.header) headers[cfg.header] = cfg.token
  return new algosdk.Algodv2(cfg.token, cfg.server, cfg.port || '', headers)
}
