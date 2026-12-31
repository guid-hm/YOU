import React, { memo, useState } from 'react'
import { Info } from 'lucide-react'
import { Modal } from './ui'
import catalog from './ursa-major.json'

// HYG v4.1 (Astronexus, CC BY-SA 4.0). Polar equidistant projection,
// centered on the north celestial pole with east to the left.
function project(ra, dec) {
  const r = (90 - dec) * 15
  const angle = ((10.95 - ra) * Math.PI) / 12
  return [493 + r * Math.sin(angle), -357 + r * Math.cos(angle)].map((n) => +n.toFixed(2))
}
const labels = {
  Alkaid: [-7, 23],
  Mizar: [0, -15],
  Alioth: [-16, 24],
  Megrez: [12, -13],
  Phecda: [-2, 23],
  Merak: [2, 26],
  Dubhe: [0, -28],
}
const stars = Object.keys(labels).map((name) => {
  const [ra, dec, mag] = catalog.find((s) => s[3] === name)
  const [x, y] = project(ra, dec)
  return { name, x, y, ra, dec, mag }
})
// Group faint points by brightness to avoid thousands of DOM elements.
const background = ['', '', '', '']
for (const [ra, dec, mag, name] of catalog) {
  if (name) continue
  const [x, y] = project(ra, dec)
  background[Math.max(0, Math.floor(mag) - 5)] += 'M' + x + ' ' + y + 'h.01'
}
const grid =
  Array.from({ length: 21 }, (_, i) => {
    const h = 9 + i / 3
    return 'M' + project(h, 70) + 'L' + project(h, 30)
  }).join('') +
  Array.from({ length: 8 }, (_, i) => {
    const dec = 35 + i * 5
    const radius = (90 - dec) * 15
    return 'M' + project(9, dec) + 'A' + radius + ',' + radius + ' 0 0 1 ' + project(16, dec)
  }).join('')
const ticks = Array.from({ length: 58 }, (_, i) => 'M' + i * 10 + ' 0v' + (i % 5 === 0 ? 8 : 3)).join('')

export const StarChart = memo(function StarChart({ mode }) {
  return (
    <svg
      className="sky-map"
      data-theme={mode}
      aria-hidden="true"
      viewBox="0 0 580 226"
      preserveAspectRatio="xMaxYMid meet"
    >
      <path d={grid} stroke="var(--axis)" strokeWidth=".8" fill="none" />
      <g stroke="var(--muted)" opacity=".55">
        <path d={ticks} />
        <path d={ticks} transform="translate(0 226) scale(1 -1)" />
      </g>
      {background.map((d, i) => (
        <path
          d={d}
          key={i}
          stroke="var(--ink)"
          strokeLinecap="round"
          strokeWidth={[2.6, 1.85, 1.45, 1.1][i]}
          opacity={[0.8, 0.65, 0.43, 0.26][i]}
        />
      ))}
      <polyline
        points={[...stars, stars[3]].map((s) => s.x + ',' + s.y).join(' ')}
        stroke="var(--signal)"
        strokeWidth="1.6"
        fill="none"
      />
      {stars.map(({ x, y, mag, name }) => {
        const [dx, dy] = labels[name]
        return (
          <g transform={'translate(' + x + ' ' + y + ')'} key={name}>
            <circle r={8 - mag} fill="var(--sky)" stroke="var(--signal)" strokeWidth="1" />
            <circle r={5.7 - mag} fill="var(--ink)" />
            {name === 'Dubhe' && (
              <g stroke="var(--gold)" fill="none" strokeWidth="1.3">
                <circle r="15" />
                <path d="M-23 0h13M23 0h-13M0 -23v13M0 23v-13" />
              </g>
            )}
            <text x={dx} y={dy} textAnchor="middle">
              {name}
            </text>
          </g>
        )
      })}
      <g className="grid-label">
        {[12, 13, 14].map((h) => (
          <text
            key={h}
            x={493 - (357 + 19) * Math.tan(((h - 10.95) * Math.PI) / 12)}
            y="23"
            textAnchor="middle"
          >
            {h}h
          </text>
        ))}
        {[55, 60].map((d) => (
          <text key={d} x="539" y={(90 - d) * 15 - 363}>
            +{d}°
          </text>
        ))}
      </g>
    </svg>
  )
})

export function Atlas() {
  const [open, setOpen] = useState(false)
  return (
    <div className="atlas">
      <StarChart />
      <button
        className="map-info"
        type="button"
        aria-label="Ursa Major star chart details"
        onClick={() => setOpen(true)}
      >
        Ursa Major <span>J2000.0</span> <Info size={14} />
      </button>
      {open && (
        <Modal title="Ursa Major" close={() => setOpen(false)}>
          <p>
            The seven stars of the Big Dipper are plotted on a grid of right ascension and declination.
            The chart uses fixed J2000.0 coordinates. Your location and time of day determine what you
            can see outdoors.
          </p>
          <div className="overflow">
            <table className="star-data">
              <thead>
                <tr>
                  <th>Star</th>
                  <th>RA (h)</th>
                  <th>Dec (°)</th>
                  <th>Mag.</th>
                </tr>
              </thead>
              <tbody>
                {stars.map(({ name, ra, dec, mag }) => (
                  <tr key={name}>
                    <td>{name}</td>
                    <td>{ra.toFixed(3)}</td>
                    <td>+{dec.toFixed(2)}</td>
                    <td>{mag.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>Lower magnitudes indicate brighter stars. The orange reticle marks Dubhe.</p>
          <small>
            Chart and cropped data adapted from the{' '}
            <a
              href="https://github.com/astronexus/HYG-Database/tree/main/hyg"
              target="_blank"
              rel="noreferrer"
            >
              Astronexus HYG v4.1 catalog
            </a>{' '}
            under{' '}
            <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">
              CC BY-SA 4.0
            </a>
            .
          </small>
        </Modal>
      )}
    </div>
  )
}

// A schematic year dial. The planet completes one revolution per calendar year.
export function YearDial({ fraction }) {
  return (
    <svg className="year-dial" viewBox="-104 -64 208 128" aria-hidden="true" fill="none">
      <g stroke="var(--edge)">
        <path d="M-104 0H104M0 -63V63" strokeDasharray="3 4" />
        <g transform="rotate(-22)">
          <ellipse rx="96" ry="40" strokeDasharray="2 4" />
          <ellipse rx="49" ry="20" />
          <ellipse rx="78" ry="32" stroke="var(--muted)" />
          {Array.from({ length: 12 }, (_, i) => (
            <path
              d="M0 -28v-8"
              transform={'scale(2.4375 1) rotate(' + i * 30 + ')'}
              strokeWidth=".55"
              key={i}
            />
          ))}
          <g
            transform={
              'translate(' +
              78 * Math.cos(fraction * Math.PI * 2) +
              ' ' +
              32 * Math.sin(fraction * Math.PI * 2) +
              ')'
            }
          >
            <circle r="9" stroke="var(--signal)" />
            <circle r="5" fill="var(--signal)" stroke="none" />
          </g>
        </g>
      </g>
      <circle r="14" fill="var(--nav-sky)" stroke="var(--gold)" strokeDasharray="1 3" />
      <circle r="9" fill="var(--gold)" />
    </svg>
  )
}
