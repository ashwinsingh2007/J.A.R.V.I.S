// The toolkit handed to harness plugins and custom harnesses: everything needed to build an adapter without
// reaching into JARVIS's files. A plugin's entry exports `(kit, manifest) => adapter`.

module.exports = {
  get BaseSession() { return require('../core/contract').BaseSession; },
  get AdapterError() { return require('../core/contract').AdapterError; },
  get ev() { return require('../core/events').ev; },
  get EventStream() { return require('../core/events').EventStream; },
  get JsonRpcPeer() { return require('../core/jsonrpc').JsonRpcPeer; },
  get createAcpAdapter() { return require('../adapters/acp').createAcpAdapter; },
  get streamJsonAdapter() { return require('../adapters/claude-code').streamJsonAdapter; },
  get chat() { return require('./models').chat; },
  get McpClient() { return require('./mcp-client').McpClient; },
  get runTurn() { return require('./loop').runTurn; },
  get readSse() { return require('./sse').readSse; },
  get proc() { return require('../core/proc'); },
  get connectors() { return require('../core/connectors'); },
};
