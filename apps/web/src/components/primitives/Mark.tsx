/** Projected faces traced from the original 1024px TARS emblem. */
export function Mark({ busy = false, walking = false }: { busy?: boolean; walking?: boolean }) {
  return <svg viewBox="137 145 189 222" fill="currentColor" aria-hidden="true" className={`tars-mark${busy ? ' assembling' : ''}${walking ? ' walking' : ''}`}>
    <path d="M261 250L278 151 290 163 271 268Z M274 273L294 163H322L292 311Z M280 148H308L320 159H293Z"/>
    <path d="M195 313L203 295V355L195 351Z M207 286L234 224V356H207Z"/>
    <path d="M238 215L302 336H271L238 269Z M238 278L268 339 258 361 238 319Z M272 340H301L291 363H262Z"/>
    <path d="M204 156H235L248 178H217Z M202 160L214 181 147 346 141 329Z M217 182H248L175 349H150Z"/>
  </svg>
}
