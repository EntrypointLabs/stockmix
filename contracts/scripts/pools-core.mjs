// Uniswap reads a hook's permissions from the low bits of its address, so MandatePools has to be deployed at an
// address ending in them. This finds a CREATE2 salt that gives one.
import { getCreate2Address, keccak256, numberToHex } from "viem";

/** The CREATE2 deployer found at the same address on nearly every chain. Call it with the salt, then the init code. */
export const CREATE2_DEPLOYER = "0x4e59b44847b379578588920cA78FbF26c0B4956C";

/** `MandatePools.FLAGS`: before initialize, before add liquidity, before swap, and before swap returns a delta. */
export const HOOK_FLAGS = 0x2888n;
const ALL_HOOK_BITS = 0x3fffn;

export function findHookAddress(initCode, from = CREATE2_DEPLOYER) {
  const bytecodeHash = keccak256(initCode);
  for (let n = 0; ; n++) {
    const salt = numberToHex(n, { size: 32 });
    const address = getCreate2Address({ from, salt, bytecodeHash });
    if ((BigInt(address) & ALL_HOOK_BITS) === HOOK_FLAGS) return { salt, address };
  }
}
