/** Preserve sub-cent limits exactly; currency rounding could hide a non-zero reservation. */
export function appearanceRecognitionCost(micros:number,currency:string):string{
  const value=BigInt(micros),fraction=(value%1_000_000n).toString().padStart(6,'0').replace(/0+$/,'');
  return `${currency} ${value/1_000_000n}${fraction?'.'+fraction:''}`;
}
