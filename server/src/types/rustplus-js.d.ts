declare module '@liamcottle/rustplus.js' {
  type Callback = (message: any) => void;
  export default class RustPlus {
    constructor(server: string, port: string | number, playerId: string, playerToken: string, useFacepunchProxy?: boolean);
    connect(): void;
    disconnect(): void;
    on(event: string, handler: (...args: any[]) => void): void;
    getInfo(cb: Callback): void;
    getMap(cb: Callback): void;
    getTeamInfo(cb: Callback): void;
    getMapMarkers(cb: Callback): void;
    getEntityInfo(entityId: number, cb: Callback): void;
    setEntityValue(entityId: number, value: boolean, cb: Callback): void;
    getTime(cb: Callback): void;
    sendTeamMessage(message: string, cb: Callback): void;
    sendRequest(request: unknown, cb: Callback, timeout?: number): void;
  }
}
