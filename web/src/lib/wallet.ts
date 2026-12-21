import {
  BSC_TESTNET_CHAIN_ID,
  BSC_TESTNET_HEX,
  BSC_TESTNET_PARAMS,
} from "../config/contracts";

interface EthereumProvider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => void;
}

declare global {
  interface Window {
    ethereum?: EthereumProvider;
  }
}

export function getEthereumProvider(): EthereumProvider | null {
  return typeof window !== "undefined" && window.ethereum ? window.ethereum : null;
}

export async function connectEvmWallet(): Promise<{
  address: string;
  chainId: number;
}> {
  const eth = getEthereumProvider();
  if (!eth) {
    throw new Error("No EVM wallet detected (install MetaMask, Rabby, or OKX Wallet)");
  }
  const accounts = (await eth.request({
    method: "eth_requestAccounts",
  })) as string[];
  const chainHex = (await eth.request({ method: "eth_chainId" })) as string;
  return {
    address: accounts[0],
    chainId: parseInt(chainHex, 16),
  };
}

export async function switchToBscTestnet(): Promise<number> {
  const eth = getEthereumProvider();
  if (!eth) throw new Error("No EVM wallet detected");
  try {
    await eth.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: BSC_TESTNET_HEX }],
    });
  } catch (err) {
    const code = (err as { code?: number })?.code;
    if (code === 4902) {
      await eth.request({
        method: "wallet_addEthereumChain",
        params: [BSC_TESTNET_PARAMS],
      });
    } else {
      throw err;
    }
  }
  return BSC_TESTNET_CHAIN_ID;
}
