import { ZamaSDK, indexedDBStorage, isEncryptedValueZero } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/viem";
import { web } from "@zama-fhe/sdk/web";
import { bscTestnet } from "@zama-fhe/sdk/chains";
import type { Address, EIP1193Provider, Hex } from "viem";
import { getPublicClient, getWalletClient } from "./chain";

let cachedSdk: { account: string; sdk: ZamaSDK } | null = null;

function getZamaSdk(account: Address): ZamaSDK {
  if (cachedSdk && cachedSdk.account.toLowerCase() === account.toLowerCase()) {
    return cachedSdk.sdk;
  }
  const config = createConfig({
    chains: [bscTestnet],
    publicClient: getPublicClient(),
    walletClient: getWalletClient(account),
    ethereum: window.ethereum as EIP1193Provider,
    relayers: {
      [bscTestnet.id]: web({ offloadEncrypt: "auto" }),
    },
    storage: indexedDBStorage,
  });
  const sdk = new ZamaSDK(config);
  cachedSdk = { account, sdk };
  return sdk;
}

export async function encryptBetInputs(
  veilMarketAddress: Address,
  userAddress: Address,
  outcomeIndex: number,
  amount: bigint
): Promise<{ encOutcomeIndex: Hex; encAmount: Hex; inputProof: Hex }> {
  const sdk = getZamaSdk(userAddress);
  const res = await sdk.encrypt({
    values: [
      { type: "euint8", value: BigInt(outcomeIndex) },
      { type: "euint64", value: amount },
    ],
    contractAddress: veilMarketAddress,
    userAddress,
  });
  return {
    encOutcomeIndex: res.encryptedValues[0],
    encAmount: res.encryptedValues[1],
    inputProof: res.inputProof,
  };
}

export async function userDecryptHandles(
  account: Address,
  items: { handle: Hex; contractAddress: Address }[]
): Promise<Record<Hex, bigint>> {
  const out: Record<Hex, bigint> = {};
  const nonZero = items.filter((x) => {
    if (isEncryptedValueZero(x.handle)) {
      out[x.handle] = 0n;
      return false;
    }
    return true;
  });
  if (nonZero.length === 0) return out;

  const sdk = getZamaSdk(account);
  const decrypted = await sdk.decryption.decryptValues(
    nonZero.map((x) => ({
      encryptedValue: x.handle,
      contractAddress: x.contractAddress,
    }))
  );
  for (const item of nonZero) {
    const val = decrypted[item.handle];
    out[item.handle] = typeof val === "bigint" ? val : BigInt(val ?? 0);
  }
  return out;
}

export async function publicDecryptHandleArray(
  account: Address,
  handles: Hex[]
): Promise<{ clearValues: bigint[]; decryptionProof: Hex }> {
  const sdk = getZamaSdk(account);
  const res = await sdk.decryption.decryptPublicValues(handles);
  return {
    clearValues: handles.map((h) => {
      const v = res.clearValues[h];
      return typeof v === "bigint" ? v : BigInt(v ?? 0);
    }),
    decryptionProof: res.decryptionProof,
  };
}
