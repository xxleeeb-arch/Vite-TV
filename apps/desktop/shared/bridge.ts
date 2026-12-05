export interface BridgeHttpInit {
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  body?: string
}

export interface BridgeHttpResponse {
  status: number
  ok: boolean
  headers: Record<string, string>
  text: string
}

export interface BridgePickedFile {
  name: string
  text: string
}

export interface DesktopBridge {
  http(url: string, init?: BridgeHttpInit): Promise<BridgeHttpResponse>
  fetchText(url: string): Promise<string>
  pickTextFile(accept: string[]): Promise<BridgePickedFile | null>
  storage: {
    getItem(key: string): Promise<string | null>
    setItem(key: string, value: string): Promise<void>
    removeItem(key: string): Promise<void>
  }
}

export const IPC = {
  http: 'platform:http',
  fetchText: 'platform:fetchText',
  pickTextFile: 'platform:pickTextFile',
  storageGet: 'storage:get',
  storageSet: 'storage:set',
  storageRemove: 'storage:remove',
} as const
