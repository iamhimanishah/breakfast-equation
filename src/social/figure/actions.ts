// The stick figure action library, moved from the approved prototype
// (docs/superpowers/specs/2026-12-11-social-app-prototype.dc.html).
// Angles rotate an arm about the shoulder (120,105); held props are drawn in world space at the
// first angle. `still` is the index into `r` of the key pose shown when motion is reduced.
// The held, props and css strings are constants written here, never user input.

export const ACTIONS = [
  'wave', 'chop', 'mash', 'stir', 'pour', 'toast', 'spread', 'crack', 'whisk', 'flip', 'sprinkle', 'serve',
] as const

export type Action = (typeof ACTIONS)[number]

export function isAction(x: string): x is Action {
  return (ACTIONS as readonly string[]).includes(x)
}

export const INK = '#0C447C'
const FOOD = '#FAC775'
const LEAF = '#9FCB7A'
const STAR = 'M0 -7 L1.8 -1.8 L7 0 L1.8 1.8 L0 7 L-1.8 1.8 L-7 0 L-1.8 -1.8 Z'

type Drawing = {
  r: number[]
  l?: number[]
  dur?: number
  held?: string
  props?: string
  css?: string
  still: number
  /** Extra rules for the still pose, for props that the arm angle does not move. */
  stillCss?: string
}

export const ACTION_DRAWINGS: Record<Action, Drawing> = {
  wave: { still: 1, r: [-140, -112, -140, -112, -140], l: [18, 18], dur: 1.8 },
  chop: {
    still: 1,
    r: [-60, -74, -60, -74, -60], l: [22, 22],
    held: '<line x1="160.7" y1="128.5" x2="169" y2="133.5" stroke-width="6"/><path d="M168 131 L193 145 Q192 150 186 149 L166 137 Z"/>',
    props: '<rect x="158" y="150" width="70" height="7" rx="3" fill="#FAEEDA"/>' +
      '<circle cx="205" cy="145" r="3.5" fill="' + FOOD + '" stroke-width="2"/><circle cx="214" cy="145" r="3.5" fill="' + LEAF + '" stroke-width="2"/><circle cx="222" cy="145" r="3.5" fill="' + FOOD + '" stroke-width="2"/>'
  },
  mash: {
    still: 1,
    r: [-50, -57, -50, -57, -50], l: [24, 24],
    held: '<line x1="158" y1="124" x2="158" y2="150"/><path d="M153 150 L163 150 M153 150 L153 157 M158 150 L158 157 M163 150 L163 157" fill="none"/>',
    props: '<path d="M136 153 Q160 184 184 153 Z"/><ellipse cx="160" cy="153" rx="21" ry="3.5" fill="' + LEAF + '"/>'
  },
  stir: {
    still: 0,
    r: [-45, -53, -39, -45], l: [24, 24],
    // Steam at its peak, as at 50% of the keyframes.
    stillCss: '.steam{opacity:1}',
    held: '<line x1="153.2" y1="138.2" x2="172" y2="161"/><ellipse cx="174.5" cy="163.5" rx="4.5" ry="3"/>',
    props: '<path class="steam" d="M192 140 q-5 -7 0 -13 q5 -6 0 -13" fill="none" stroke="#85B7EB"/><path class="steam s2" d="M205 140 q-5 -7 0 -13 q5 -6 0 -13" fill="none" stroke="#85B7EB"/>' +
      '<rect x="146" y="150" width="72" height="38" rx="8"/><path d="M139 160 L146 160 M218 160 L225 160" fill="none"/>',
    css: '.steam{animation:fig-steam 1.6s ease-in-out infinite;opacity:0}.s2{animation-delay:.8s}@keyframes fig-steam{0%{opacity:0;transform:translateY(4px)}50%{opacity:1}100%{opacity:0;transform:translateY(-6px)}}'
  },
  pour: {
    still: 1,
    r: [-95, -78, -78, -95], l: [22, 22], dur: 2,
    // The stream at full strength.
    stillCss: '.stream{opacity:1}',
    held: '<rect x="168" y="89" width="22" height="27" rx="5"/><path d="M190 93 L199 89" fill="none"/>',
    props: '<line class="stream" x1="200" y1="117" x2="200" y2="151" stroke="#378ADD" stroke-width="3.5"/><path d="M176 152 Q200 182 224 152 Z"/>',
    css: '.stream{animation:fig-stream 2s linear infinite;opacity:0}@keyframes fig-stream{0%,30%{opacity:0}38%,62%{opacity:1}70%,100%{opacity:0}}'
  },
  toast: {
    still: 1,
    r: [-38, -46, -38], l: [20, 44, 20],
    props: '<rect class="pop" x="160" y="134" width="17" height="22" rx="4" fill="' + FOOD + '"/><rect class="pop p2" x="184" y="134" width="17" height="22" rx="4" fill="' + FOOD + '"/>' +
      '<rect x="150" y="148" width="62" height="40" rx="10"/><path d="M160 148 L179 148 M182 148 L203 148" stroke-width="4" fill="none"/><path d="M212 162 L220 162" fill="none"/>',
    css: '.pop{animation:fig-pop 1.6s ease-in-out infinite}.p2{animation-delay:.12s}@keyframes fig-pop{0%,30%{transform:translateY(0)}50%{transform:translateY(-20px)}70%,100%{transform:translateY(0)}}'
  },
  spread: {
    still: 0,
    r: [-55, -62, -55], l: [24, 24],
    held: '<line x1="158.5" y1="132" x2="165" y2="141" stroke-width="6"/><path d="M164 140 L197 145.5 Q198 149 194 149 L163 145 Z"/>',
    props: '<rect x="150" y="150" width="68" height="13" rx="5" fill="' + FOOD + '"/><rect class="smear" x="153" y="146.5" width="62" height="4.5" rx="2.25" fill="' + LEAF + '" stroke="none"/>',
    css: '.smear{transform-box:fill-box;transform-origin:left center;animation:fig-smear 1.6s ease-in-out infinite}@keyframes fig-smear{0%{transform:scaleX(.2)}60%,88%{transform:scaleX(1)}100%{transform:scaleX(.2)}}'
  },
  crack: {
    still: 0,
    r: [-80, -76, -80], l: [-62, -58, -62], dur: 1.8,
    // Shell halves open as at 50%, with the yolk on its way to the bowl.
    stillCss: '.et{transform:translate(-6px,-7px) rotate(-25deg)}.eb{transform:translate(6px,6px) rotate(25deg)}.yolk{opacity:1;transform:translateY(22px)}',
    props: '<path d="M158 153 Q182 182 206 153 Z"/><circle class="yolk" cx="182" cy="116" r="4.5" fill="#EF9F27" stroke="none"/>' +
      '<path class="et" d="M172 112 A10 12 0 0 1 192 112 Z"/><path class="eb" d="M172 112 A10 12 0 0 0 192 112 Z"/>',
    css: '.et,.eb{transform-box:fill-box;transform-origin:center}.et{animation:fig-et 1.8s ease-in-out infinite}.eb{animation:fig-eb 1.8s ease-in-out infinite}' +
      '@keyframes fig-et{0%,25%{transform:none}50%,85%{transform:translate(-6px,-7px) rotate(-25deg)}100%{transform:none}}' +
      '@keyframes fig-eb{0%,25%{transform:none}50%,85%{transform:translate(6px,6px) rotate(25deg)}100%{transform:none}}' +
      '.yolk{animation:fig-yolk 1.8s ease-in infinite;opacity:0}@keyframes fig-yolk{0%,40%{transform:translateY(0);opacity:0}48%{opacity:1;transform:translateY(2px)}78%{opacity:1;transform:translateY(34px)}88%,100%{opacity:0;transform:translateY(34px)}}'
  },
  whisk: {
    still: 0,
    r: [-50, -58, -43, -58, -43, -58, -50], l: [24, 24],
    held: '<line x1="156" y1="135.2" x2="160" y2="147"/><path d="M160 147 Q151 158 160 165 Q169 158 160 147 Z M160 147 Q156 158 160 165 Q164 158 160 147" fill="none" stroke-width="2.5"/>',
    props: '<path d="M136 153 Q163 186 190 153 Z"/><ellipse cx="163" cy="153" rx="23" ry="3.5" fill="' + FOOD + '"/>'
  },
  flip: {
    still: 2,
    r: [-60, -60, -71, -60, -60], l: [24, 24], dur: 1.8,
    // Mid-flip, as at 60% of the cake keyframes.
    stillCss: '.cake{transform:translateY(-34px) rotate(180deg)}',
    held: '<line x1="160.7" y1="128.5" x2="177" y2="128.5" stroke-width="4"/><path d="M176 126 L214 126 Q212 135 205 135 L185 135 Q178 135 176 126 Z"/>',
    props: '<ellipse class="cake" cx="195" cy="122.5" rx="13" ry="3.5" fill="' + FOOD + '"/>',
    css: '.cake{transform-box:fill-box;transform-origin:center;animation:fig-cake 1.8s ease-in-out infinite}@keyframes fig-cake{0%,30%{transform:translateY(0) rotate(0deg)}60%{transform:translateY(-34px) rotate(180deg)}85%,100%{transform:translateY(0) rotate(360deg)}}'
  },
  sprinkle: {
    still: 0,
    r: [-100, -95, -100, -95, -100], l: [22, 22], dur: 1.5,
    // Grains spread along their fall from the hand to the plate.
    stillCss: '.dot{opacity:1;transform:translateY(10px)}.d2{transform:translateY(24px)}.d3{transform:translateY(38px)}',
    held: '<circle cx="168" cy="100" r="3.5"/>',
    props: '<ellipse cx="176" cy="158" rx="30" ry="6"/><path d="M158 156 Q176 146 194 156 Z" fill="' + FOOD + '"/>' +
      '<circle class="dot" cx="166" cy="106" r="2.4" fill="' + INK + '" stroke="none"/><circle class="dot d2" cx="172" cy="106" r="2.4" fill="' + INK + '" stroke="none"/><circle class="dot d3" cx="178" cy="106" r="2.4" fill="' + INK + '" stroke="none"/>',
    css: '.dot{animation:fig-dot 1.5s ease-in infinite;opacity:0}.d2{animation-delay:.5s}.d3{animation-delay:1s}@keyframes fig-dot{0%{transform:translateY(0);opacity:1}100%{transform:translateY(44px);opacity:0}}'
  },
  serve: {
    still: 1,
    r: [-130, -124, -130], l: [150, 126, 150], dur: 1.8,
    held: '<path d="M154 66 Q170 46 186 66 Z" fill="' + FOOD + '"/><ellipse cx="170" cy="68" rx="24" ry="5"/>',
    props: '<g transform="translate(206 44)"><path class="sp" d="' + STAR + '" fill="#EF9F27" stroke="none"/></g><g transform="translate(214 80)"><path class="sp s2" d="' + STAR + '" fill="#EF9F27" stroke="none"/></g><g transform="translate(186 26)"><path class="sp s3" d="' + STAR + '" fill="#EF9F27" stroke="none"/></g>',
    css: '.sp{transform-box:fill-box;transform-origin:center;animation:fig-sp 1.8s ease-in-out infinite}.s2{animation-delay:.6s}.s3{animation-delay:1.2s}@keyframes fig-sp{0%,100%{transform:scale(.3);opacity:.25}50%{transform:scale(1.15);opacity:1}}'
  }
}
