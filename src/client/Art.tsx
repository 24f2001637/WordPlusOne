import { useId } from "react";
export function Animal({
  fox = false,
  holding = false,
}: {
  fox?: boolean;
  holding?: boolean;
}) {
  const id = useId();
  const paint = (i: number) => "url(#" + id + i + ")";
  return (
    <svg aria-hidden="true" viewBox="0 0 120 126">
      <defs>
        {[
          ["#ffae32", "#ff5900", "#db2800"],
          ["#5830bf", "#241266", "#130740"],
          ["#ffffff", "#fffaf4", "#f6dece"],
          ["#ad60ff", "#7325ef", "#410d99"],
        ].map(([light, mid, deep], i) => (
          <radialGradient key={i} id={id + i} cx="42%" cy="25%" r="78%">
            <stop stopColor={light} />
            <stop offset=".68" stopColor={mid} />
            <stop offset="1" stopColor={deep} />
          </radialGradient>
        ))}
      </defs>
      <ellipse cx="60" cy="116" rx="48" ry="7" fill="#311169" opacity=".13" />
      {fox ? (
        <g>
          <path fill="#ec4608" d="M77 105Q124 118 112 56Q76 72 77 105" />
          <path fill={paint(2)} d="M112 56Q99 61 93 69L113 80Z" />
          <path fill="#fb5708" d="M33 113Q30 54 60 54T87 113Z" />
          <ellipse fill={paint(2)} cx="60" cy="96" rx="16" ry="18" />
          <path
            fill={paint(0)}
            stroke="#e54208"
            strokeWidth="3"
            d="M13 63Q9 2 22 5L44 23Q60 17 76 23L99 5Q110 2 107 63Q62 104 13 63Z"
          />
          <path fill="#ae2c11" d="M20 38L22 14L36 28ZM100 38L98 14L84 28Z" />
          <path
            fill={paint(2)}
            d="M9 54Q29 44 60 64Q91 44 111 54Q62 111 9 54Z"
          />
          <path fill="#271240" d="M51 59Q60 55 69 59Q60 74 51 59" />
          <path
            stroke="#271240"
            strokeWidth="3"
            fill="none"
            strokeLinecap="round"
            d="M51 68Q60 79 69 68"
          />
        </g>
      ) : (
        <g>
          <path
            stroke="#211163"
            strokeWidth="16"
            strokeLinecap="round"
            d={holding ? "M91 72L113 54" : "M30 70L10 96M91 72L113 54"}
          />
          <rect fill={paint(1)} x="16" y="9" width="88" height="106" rx="43" />
          <path fill={paint(2)} d="M60 39C19 -6 2 113 60 113S101 -6 60 39" />
          <path fill="#ff9900" d="M44 56Q60 44 76 56Q60 77 44 56" />
          <path
            stroke={paint(3)}
            strokeLinecap="round"
            strokeWidth="12"
            fill="none"
            d="M23 74Q60 88 97 74M41 83L37 106"
          />
        </g>
      )}
      {[39, 81].map((x) => (
        <g key={x}>
          {fox ? (
            <path
              d={"M" + (x - 6) + " 48q6 -10 12 0"}
              fill="none"
              stroke="#271240"
              strokeWidth="4.5"
              strokeLinecap="round"
            />
          ) : (
            <ellipse cx={x} cy="46" rx="6" ry="8" fill="#180e43" />
          )}
          {!fox && <circle cx={x + 1} cy="43" r="2.6" fill="white" />}
          <ellipse
            cx={x + (x < 60 ? -6 : 6)}
            cy="58"
            rx="7"
            ry="4"
            fill="#ff9086"
          />
          <ellipse
            cx={x}
            cy="112"
            rx="14"
            ry="6"
            fill={fox ? "#702219" : "#ff9300"}
          />
        </g>
      ))}
    </svg>
  );
}

// The cover is a standalone illustration. Its letters never enter the match state.
function Block({
  x,
  y,
  letter,
  orange = false,
  angle = 0,
}: {
  x: number;
  y: number;
  letter: string;
  orange?: boolean;
  angle?: number;
}) {
  const tone = orange ? "ember" : "iris";
  return (
    <g transform={`translate(${x},${y}) rotate(${angle} 27 27)`}>
      <rect
        x="0"
        y="4"
        width="55"
        height="55"
        rx="11"
        fill={orange ? "#a83722" : "#352177"}
      />
      <rect
        width="55"
        height="54"
        rx="11"
        fill={orange ? "#df521b" : "#4d2db0"}
      />
      <rect y="-4" width="55" height="54" rx="11" fill={`url(#${tone})`} />
      <path
        d="M4 9Q5 -1 15 -1H42Q50 -1 51 7"
        stroke="white"
        strokeOpacity=".4"
        strokeWidth="2.3"
        strokeLinecap="round"
        fill="none"
      />
      <text
        x="27.5"
        y="39"
        fontSize="46"
        textAnchor="middle"
        fill="#331340"
        opacity=".26"
      >
        {letter}
      </text>
      <text x="27.5" y="37" fontSize="46" textAnchor="middle" fill="#fffaf0">
        {letter}
      </text>
    </g>
  );
}
function Star({
  x,
  y,
  size,
  color,
}: {
  x: number;
  y: number;
  size: number;
  color: string;
}) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${size / 40})`}
      d="M0 -23Q3 -3 20 0Q3 4 0 23Q-4 4 -20 0Q-3 -3 0 -23Z"
      fill={color}
    />
  );
}
export function Art() {
  return (
    <svg className="coverArt" viewBox="0 0 690 610" aria-hidden="true">
      <defs>
        {[
          ["iris", "#9461ff", "#5b34dc"],
          ["ember", "#ffaf41", "#f46617"],
          ["plum", "#a887ff", "#7351d0"],
          ["inset", "#aa8fe7", "#cfbbff"],
        ].map(([id, top, bottom]) => (
          <linearGradient key={id} id={id} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor={top} />
            <stop offset="1" stopColor={bottom} />
          </linearGradient>
        ))}
        <radialGradient id="shade">
          <stop stopColor="#52237e" stopOpacity=".28" />
          <stop offset="1" stopColor="#52237e" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="354" cy="562" rx="307" ry="34" fill="url(#shade)" />
      <g transform="translate(83 -1) rotate(-13 119 130)">
        <svg width="243" height="255">
          <Animal holding />
        </svg>
      </g>
      <g transform="translate(360 -24) rotate(12 109 106)">
        <svg width="217" height="228">
          <Animal fox />
        </svg>
      </g>
      <g transform="rotate(-7 338 356)">
        <rect x="142" y="178" width="402" height="392" rx="38" fill="#301c69" />
        <rect x="142" y="172" width="402" height="391" rx="37" fill="#5a36a4" />
        <rect
          x="142"
          y="159"
          width="402"
          height="393"
          rx="36"
          fill="url(#plum)"
          stroke="#422484"
          strokeWidth="5"
        />
        <rect
          x="149"
          y="165"
          width="388"
          height="377"
          rx="31"
          fill="#e6d8ff"
          stroke="#fffcff"
          strokeWidth="4"
        />
        <rect x="156" y="172" width="374" height="363" rx="24" fill="#deceff" />
        {["......", "...G..", ".PLAY.", "...M..", "...E..", "......"].map(
          (row, j) =>
            [...row].map((letter, i) => {
              const x = 165 + i * 60,
                y = 182 + j * 58;
              return (
                <g key={i}>
                  <rect
                    x={x}
                    y={y + 3}
                    width="55"
                    height="53"
                    rx="11"
                    fill="#fff"
                    opacity=".76"
                  />
                  <rect
                    x={x}
                    y={y}
                    width="55"
                    height="53"
                    rx="11"
                    fill="#9475d8"
                  />
                  <rect
                    x={x}
                    y={y + 3}
                    width="55"
                    height="50"
                    rx="10"
                    fill="url(#inset)"
                  />
                  {letter !== "." && (
                    <Block
                      x={x}
                      y={y - 3}
                      letter={letter}
                      orange={j !== 2 || i === 3}
                    />
                  )}
                </g>
              );
            }),
        )}
        <path
          d="M187 155Q189 144 206 144Q227 144 229 160L231 172Q229 182 215 181Q191 177 187 155Z"
          fill="#251858"
        />
        <path
          d="M191 153Q198 146 212 148"
          stroke="#6344ae"
          fill="none"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <g transform="translate(456 150) rotate(-9)">
          <rect width="46" height="30" rx="15" fill="#85331c" />
          <path
            d="M13 27V19M29 29V21"
            stroke="#572244"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </g>
      </g>
      <g className="freeTile">
        <Block x={68} y={385} angle={-19} orange letter="B" />
      </g>
      <g className="freeTile">
        <Block x={572} y={303} angle={16} letter="R" />
      </g>
      <g fill="none" strokeLinecap="round" strokeWidth="7">
        <path
          d="M88 110l-27 -15M108 85l-10 -25M77 136l-16 1"
          stroke="#fba628"
        />
        <path d="M587 41l16 -21M597 67l25 -6" stroke="#8152cd" />
      </g>
      <Star x={329} y={69} size={44} color="#ffac1d" />
      <Star x={354} y={39} size={21} color="#ff842b" />
      <Star x={71} y={311} size={27} color="#8657ea" />
      <Star x={601} y={433} size={46} color="#ffa621" />
      <Star x={633} y={408} size={22} color="#ff761e" />
      <Star x={135} y={502} size={27} color="#9559fe" />
    </svg>
  );
}

function Pines({
  start,
  base,
  count,
  scale = 1,
}: {
  start: number;
  base: number;
  count: number;
  scale?: number;
}) {
  return (
    <g>
      {Array.from({ length: count }, (_, i) => (
        <path
          key={i}
          transform={`translate(${start + 28 * scale * i} ${base + Math.sin(i * 4) * 9}) scale(${scale * (0.48 + ((i * 37) % 17) / 26)})`}
          d="M0 45V-98L-16 -64L-9 -66L-24 -42L-14 -46L-30 -15L-7 -19L-6 45H6L7 -19L30 -15L14 -46L24 -42L9 -66L16 -64L0 -98Z"
        />
      ))}
    </g>
  );
}
export function Valley() {
  return (
    <div className="valley" aria-hidden="true">
      <svg viewBox="0 0 1600 440" preserveAspectRatio="none">
        <path
          fill="#ffc984"
          opacity=".34"
          d="M0 55L120 115L180 94L450 227L730 294L1120 238L1290 194L1450 88L1510 120L1600 32V440H0Z"
        />
        <path
          fill="#ebc1bf"
          d="M0 106L72 132L138 100L260 190L330 178L510 228L890 362L1220 224L1350 192L1490 118L1548 153L1600 138V440H0Z"
        />
        <path
          fill="#eed1ca"
          d="M138 100L260 190L330 178L510 228L219 214L164 167L182 167ZM1490 118L1548 153L1600 138V220L1474 191Z"
        />
        <path
          fill="#caa5cd"
          d="M0 153Q163 193 253 244Q368 231 547 301T960 331Q1270 266 1330 241Q1462 195 1600 187V440H0Z"
        />
        <g fill="#a489c5">
          <Pines start={-2} base={255} count={18} scale={0.53} />
          <Pines start={1400} base={289} count={15} scale={0.62} />
          <path d="M0 219Q220 228 430 326T968 360Q1210 281 1378 271T1600 231V440H0Z" />
        </g>
        <g fill="#785fae">
          <Pines start={0} base={300} count={9} />
          <Pines start={1360} base={314} count={12} />
          <path d="M0 262C247 288 359 384 675 376S1250 335 1600 261V440H0Z" />
        </g>
        <g fill="#504383">
          <Pines start={-16} base={352} count={6} scale={1.65} />
          <Pines start={1470} base={336} count={5} scale={1.45} />
          <path d="M0 311Q309 342 517 406T1120 408Q1350 329 1600 307V440H0Z" />
        </g>
        <path
          d="M0 365Q310 367 413 440H0ZM1600 364Q1263 401 1218 440H1600Z"
          fill="#372e68"
        />
      </svg>
    </div>
  );
}
