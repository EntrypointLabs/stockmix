// A tiny in-process chain for contract tests: deploy, call and read with viem's ABI coding on @ethereumjs/vm,
// with full control of the block timestamp.
import { readFileSync } from "node:fs";
import { createBlock } from "@ethereumjs/block";
import { Common, Hardfork, Mainnet } from "@ethereumjs/common";
import { createAddressFromString } from "@ethereumjs/util";
import { createVM, type VM } from "@ethereumjs/vm";
import { privateKeyToAccount } from "viem/accounts";
import { findHookAddress } from "../scripts/pools-core.mjs";
import {
  BaseError, bytesToHex, concat, getAddress, decodeErrorResult, decodeFunctionResult, encodeDeployData, encodeFunctionData,
  hexToBytes, keccak256, parseAbi, toHex, type Abi, type Address, type Hex,
} from "viem";

type Artifact = { abi: Abi; bytecode: Hex };
/** Uniswap's own published builds, so the hook is tested against the real PoolManager and router code. */
const UNISWAP: Record<string, string> = {
  PoolManager: "v4-core/out/PoolManager.sol/PoolManager.json",
  MockV4Router: "v4-periphery/foundry-out/MockV4Router.sol/MockV4Router.json",
};

export const artifact = (name: string): Artifact => {
  if (!UNISWAP[name]) return JSON.parse(readFileSync(new URL(`../out/${name}.json`, import.meta.url), "utf8"));
  const { abi, bytecode } = JSON.parse(readFileSync(new URL(`../node_modules/@uniswap/${UNISWAP[name]}`, import.meta.url), "utf8"));
  return { abi, bytecode: bytecode.object };
};

export const account = (label: string): Address => getAddress(`0x${keccak256(toHex(label)).slice(26)}`);

/** Every custom error and Error(string) across our contracts, for decoding reverts. */
const errorAbi = ["MandateVault", "MandateFactory", "MandateCards", "MandatePools", "MockToken", "MockUSDC", "MockOracle", "MockSwap", "PoolManager", "MockV4Router"]
  .flatMap((name) => artifact(name).abi.filter((item) => item.type === "error"))
  .concat(parseAbi(["error WrappedError(address target, bytes4 selector, bytes reason, bytes details)"]));

/** Reads a revert, looking inside the wrapper Uniswap puts around errors thrown by a hook. */
function decodeRevert(data: Hex): Reverted {
  const { errorName, args = [] } = decodeErrorResult({ abi: errorAbi, data });
  if (errorName === "WrappedError") return decodeRevert(args[2] as Hex);
  return errorName === "Error" ? new Reverted(String(args[0])) : new Reverted(errorName, args);
}

const CREATE2_DEPLOYER_CODE = "0x604580600e600039806000f350fe7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffe03601600081602082378035828234f58015156039578182fd5b8082525050506014600cf3";

export class Reverted extends Error {
  constructor(public reason: string, public args: readonly unknown[] = []) { super(`reverted: ${reason}`); }
}

export class Chain {
  time = 1_800_000_000;
  private constructor(private vm: VM, private common: Common) {}

  static async create() {
    const common = new Common({ chain: Mainnet, hardfork: Hardfork.Cancun });
    return new Chain(await createVM({ common }), common);
  }

  warp(seconds: number) { this.time += seconds; }

  private async run(from: Address, data: Hex, to?: Address) {
    const block = createBlock({ header: { timestamp: BigInt(this.time), number: 1n, gasLimit: 60_000_000n, baseFeePerGas: 0n } },
      { common: this.common });
    const result = await this.vm.evm.runCall({
      caller: createAddressFromString(from), origin: createAddressFromString(from),
      to: to ? createAddressFromString(to) : undefined, data: hexToBytes(data), gasLimit: 50_000_000n, block,
    });
    if (result.execResult.exceptionError) {
      const raw = bytesToHex(result.execResult.returnValue);
      if (raw === "0x") throw new Reverted(result.execResult.exceptionError.error);
      try {
        throw decodeRevert(raw);
      } catch (error) {
        if (error instanceof Reverted) throw error;
        if (error instanceof BaseError) throw new Reverted(`undecoded ${raw}`);
        throw error;
      }
    }
    return result;
  }

  async deploy(name: string, args: unknown[] = [], from = account("deployer")): Promise<Contract> {
    const { abi, bytecode } = artifact(name);
    const result = await this.run(from, encodeDeployData({ abi, bytecode, args }));
    return new Contract(this, getAddress(result.createdAddress!.toString()), abi);
  }

  /** Deploys a Uniswap hook at an address carrying its permission bits, the way deploy-pools.mjs does. */
  async deployHook(name: string, args: unknown[]): Promise<Contract> {
    const { abi, bytecode } = artifact(name);
    const factory = await this.run(account("deployer"), CREATE2_DEPLOYER_CODE);
    const from = getAddress(factory.createdAddress!.toString());
    const initCode = encodeDeployData({ abi, bytecode, args });
    const { salt, address } = findHookAddress(initCode, from);
    await this.run(account("deployer"), concat([salt, initCode]), from);
    return new Contract(this, address, abi);
  }

  at(name: string, address: Address) { return new Contract(this, address, artifact(name).abi); }

  /** Sends a call and commits its state changes. */
  async send(contract: Contract, fn: string, args: unknown[] = [], from = account("deployer")) {
    const result = await this.run(from, encodeFunctionData({ abi: contract.abi, functionName: fn, args }), contract.address);
    return decodeFunctionResult({ abi: contract.abi, functionName: fn, data: bytesToHex(result.execResult.returnValue) });
  }

  /** Reads without changing state: the call runs on a checkpoint that is rolled back. */
  async read(contract: Contract, fn: string, args: unknown[] = []) {
    await this.vm.evm.stateManager.checkpoint();
    try { return await this.send(contract, fn, args, account("reader")); }
    finally { await this.vm.evm.stateManager.revert(); }
  }
}

export class Contract {
  constructor(public chain: Chain, public address: Address, public abi: Abi) {}
  read(fn: string, args: unknown[] = []) { return this.chain.read(this, fn, args) as Promise<any>; } // eslint-disable-line @typescript-eslint/no-explicit-any
  send(fn: string, args: unknown[] = [], from?: Address) { return this.chain.send(this, fn, args, from) as Promise<any>; } // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** Mandate's publish-permit key in tests, and permits signed with it for `MandateFactory.create`. */
export const publisherAccount = privateKeyToAccount(keccak256(toHex("publisher")));

export async function permitFor(factory: Contract, indexId: string, creator: Address, deadline = 2n ** 64n, signer = publisherAccount) {
  const digest = await factory.read("publishDigest", [indexId, creator, deadline]) as Hex;
  return { deadline, signature: await signer.sign({ hash: digest }) };
}

/** The adapter contracts/scripts/deploy-core.mjs expects, signing permits with `publisherAccount`. */
export function deployAdapter(chain: Chain) {
  return {
    account: account("deployer"),
    deploy: (name: string, args: unknown[]) => chain.deploy(name, args),
    send: (contract: Contract, fn: string, args: unknown[]) => contract.send(fn, args),
    read: (contract: Contract, fn: string, args: unknown[]) => contract.read(fn, args),
    signDigest: (hash: Hex) => publisherAccount.sign({ hash }),
  };
}
