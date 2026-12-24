// Local ink-and-wash illustrations. No third-party icon requests or model HTML.
function ingredient(name: string) {
  if (/葱|韭/.test(name))
    return (
      <>
        <path fill="#7ea862" d="M9 28 23 3l-2 13L30 6 16 30z" />
        <path fill="#fff5cf" d="m6 26 9-9 5 4-8 11q-12 6-6-6Z" />
        <path d="M6 32 2 34m5-2-1 3" />
      </>
    )
  if (/姜/.test(name))
    return (
      <>
        <path
          fill="#f2c46d"
          d="M6 24Q1 20 6 17l5 1-1-9q2-6 7-3l2 5 5-6q7-2 6 6l-6 9q10-1 7 6l-9 2-4 5q-7 1-8-5Z"
        />
        <path d="m11 18 4 4m4-11 2 5m3 4-4 2M12 29l4 1" />
      </>
    )
  if (/蒜|洋葱/.test(name))
    return (
      <>
        <path
          fill="#fff3da"
          d="M16 4h4q-1 7 7 10c14 12-3 21-11 17C3 33 0 21 8 15q8-4 8-11Z"
        />
        <path d="M15 14q-11 16 2 17m4-17q10 12-2 17M14 32l-1 2m6-2v2" />
      </>
    )
  if (/八角|大料|茴香/.test(name))
    return (
      <>
        {Array.from({ length: 8 }, (_, i) => (
          <path
            key={i}
            transform={'rotate(' + i * 45 + ' 18 18)'}
            fill="#b67347"
            d="M18 18Q10 13 18 2q7 12 0 16Zm0-3V8"
          />
        ))}
        <circle fill="#75452d" cx="18" cy="18" r="3" />
      </>
    )
  if (/花椒|胡椒|芝麻|豆豉/.test(name))
    return (
      <>
        {[
          [6, 16],
          [14, 9],
          [25, 8],
          [18, 18],
          [27, 21],
          [12, 27],
          [23, 29],
        ].map(([x, y]) => (
          <g key={x}>
            <circle cx={x} cy={y} r="4" fill="#a35432" />
            <path d={'M' + (x - 2) + ' ' + y + 'q1 -3 3 -2'} stroke="#efd6a2" />
          </g>
        ))}
      </>
    )
  if (/油|抽|酒|醋|露|酱汁|奶|蜜/.test(name))
    return (
      <>
        <path fill="#fff2cb" d="M14 6h8v6q5 4 5 7v12q-9 3-18 0V19q0-4 5-7Z" />
        <path
          fill={/抽|醋/.test(name) ? '#553324' : '#dc922d'}
          d="M10 18h16v12H10z"
        />
        <path fill="#cd5042" d="M13 3h10v4H13z" />
        <path fill="#fff1c1" d="M10 21h16v6H10z" />
        <path d="M13 19v-2l2-2" stroke="#fff" />
      </>
    )
  if (/冰糖|方糖|豆腐/.test(name))
    return (
      <>
        {[
          [3, 13],
          [17, 16],
          [10, 4],
        ].map(([x, y]) => (
          <g key={x} transform={'translate(' + x + ' ' + y + ')'}>
            <path fill="#f8f5df" d="m0 4 7-4 7 4v9l-7 4-7-4Z" />
            <path fill="#c4dad9" d="M7 8 14 4v9l-7 4Z" />
            <path d="m0 4 7 4" />
          </g>
        ))}
      </>
    )
  if (/辣椒|小米辣/.test(name))
    return (
      <>
        <path fill="#df5540" d="M3 30q11-3 14-16 3-9 11-5c9 9-11 24-25 21Z" />
        <path fill="#749053" d="m20 9 6-2 2-5 2 1-1 5 3 6-6-3-4 3Z" />
        <path stroke="#ffc197" d="m14 25 6-7" />
      </>
    )
  if (/番茄|西红柿|苹果/.test(name))
    return (
      <>
        <path fill="#ed7151" d="M17 9C1 3-3 29 15 32c21 3 24-29 2-23Z" />
        <path fill="#779451" d="m17 9-2-6 4 5 8-3-5 5 4 3-8-1-6 4 1-5-6-3Z" />
        <path stroke="#ffddaf" strokeWidth="2" d="M7 19q0-3 2-4" />
      </>
    )
  if (/蛋/.test(name))
    return (
      <>
        <path fill="#ebbd8d" d="M14 5c8-2 15 17 5 22C0 36-1 10 14 5Z" />
        <ellipse
          cx="22"
          cy="23"
          rx="12"
          ry="9"
          fill="#fffdf2"
          transform="rotate(-26 22 23)"
        />
        <circle cx="22" cy="23" r="5" fill="#f4ac36" />
      </>
    )
  if (/鱼/.test(name))
    return (
      <>
        <path fill="#a0bfbe" d="M3 17Q13 3 27 16l6-5v14l-6-5Q12 33 3 17Z" />
        <path d="M13 11q5 6 0 13m5-10q4 3 0 6m4-4 1 2" />
        <circle cx="9" cy="16" r="1" />
      </>
    )
  if (/肉|排骨|五花|猪|牛|羊|火腿/.test(name))
    return (
      <>
        <path fill="#db7770" d="M3 11q6-5 15-2t15-1v18q-6 4-15 1T3 28Z" />
        <path
          fill="#ffe5ca"
          d="M3 14q6-4 15-1t15-1v4q-6 4-15 1T3 18zm0 9q6-5 15-2t15-1v4q-6 4-15 1T3 26Z"
        />
      </>
    )
  if (/鸡|鸭|鹅/.test(name))
    return (
      <>
        <path fill="#fff8dc" d="m16 22-6 6q1 8-5 4-6-2 1-7l6-7z" />
        <path fill="#dc9355" d="M9 21Q9 5 23 4c15-1 13 22-8 23Z" />
        <path stroke="#ffdda0" strokeWidth="2" d="M15 15q2-6 7-6" />
      </>
    )
  if (/叶|菜|香草|芹|菠菜|罗勒/.test(name))
    return (
      <>
        <path fill="#a9ba69" d="M11 28Q-2 20 8 4q12 8 3 24Z" />
        <path fill="#819e50" d="M11 29Q10 11 31 6q1 19-20 23Z" />
        <path d="M6 34 26 12m-8 9v-5m1 5 6-2M11 27 8 11" />
      </>
    )
  if (/土豆|马铃薯|薯/.test(name))
    return (
      <>
        <path
          fill="#e9bb72"
          d="M8 14C12-1 34 5 32 17Q30 30 12 30C2 30-1 20 8 14Z"
        />
        <path d="m8 21 2 1m7-11 2 1m2 10 2-1m-8-5 1 1" />
      </>
    )
  return (
    <>
      <path
        fill={/水|汤/.test(name) ? '#a5c8d4' : '#ffefd1'}
        d="M3 18q16-18 30 0Z"
      />
      <path fill="#d6e4df" d="M2 18h32q-3 13-16 13T2 18Z" />
      <path d="M5 22h26m-19 9h12" />
    </>
  )
}

function technique(name: string) {
  if (/切|备|洗|处理/.test(name))
    return (
      <>
        <path fill="#efd4aa" d="M2 26h32v5H2z" />
        <path fill="#dbe1dd" d="M3 13 22 7l3 9-18 7z" />
        <path fill="#976342" d="m22 7 10-4 1 4-10 4z" />
        <path d="m10 12 6-2" stroke="#fff" />
      </>
    )
  if (/炒|煎|炸|翻|爆/.test(name))
    return (
      <>
        <path fill="#f5dec4" d="M2 17h25q-2 11-13 11T2 17Z" />
        <path d="m25 19 9-7M12 17 23 4" strokeWidth="2.3" />
        <path
          fill="#e0984d"
          d="M4 16q1-6 6-3 2-5 6-1 6-3 8 4Zm6 17 2-3 1 3m4 0 2-3 1 3"
        />
      </>
    )
  if (/盛|装盘|出锅|拌|腌|调/.test(name))
    return (
      <>
        <ellipse cx="18" cy="23" rx="16" ry="6" fill="#fff4da" />
        <path fill="#c0814d" d="M6 22q1-8 7-6 5-9 10-1 5-2 7 7Z" />
        <path d="m16 15 15-12M20 16 33 5" />
      </>
    )
  return (
    <>
      <path
        fill="#f5dec3"
        d="M6 16h24v10q0 3-4 3H10q-4 0-4-3Zm0 3H1v3h5m24-3h5v3h-5"
      />
      <path fill="#fff4da" d="M4 16q14-9 28 0Zm12-5V9h4v2Z" />
      <path d="M10 10Q6 8 10 4m16 6q-4-2 0-6M12 33l1-2m4 2 1-2m4 2 1-2" />
    </>
  )
}

export function RecipeArt({
  name,
  step = false,
}: {
  name: string
  step?: boolean
}) {
  return (
    <svg
      viewBox="0 0 36 36"
      aria-hidden="true"
      fill="none"
      stroke="#5e3d29"
      strokeWidth="1.15"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {step ? technique(name) : ingredient(name)}
    </svg>
  )
}
