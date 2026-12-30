"use client";

import { useState } from "react";

const DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
/** An ordinary owner: evenings in the week, long days at the weekend. From 0 (never) to 3 (always). */
const usage = (day: number, hour: number): number => {
  if (day >= 5) return hour < 10 ? 0 : hour < 12 ? 1 : hour < 19 ? 2 : hour < 23 ? 3 : 1;
  if (hour === 7) return 1;
  if (hour < 18) return 0;
  return hour === 18 ? 1 : hour < 23 ? 3 : day === 4 ? 2 : 1;
};
const WEDNESDAY = 2;

export function Week() {
  const [hour, setHour] = useState(3);
  const level = usage(WEDNESDAY, hour);
  const strange = level === 0;
  return (
    <div className="week">
      <div
        className="grid"
        role="img"
        aria-label="Heures d'utilisation du PC sur une semaine : surtout le soir, et la journée le week-end."
      >
        {DAYS.map((name, day) => (
          <div className="day" key={name}>
            <span>
              {name.slice(0, 3)}
              <span className="rest">{name.slice(3)}</span>
            </span>
            {Array.from({ length: 24 }, (_, h) => (
              <i
                key={h}
                data-level={usage(day, h)}
                data-now={day === WEDNESDAY && h === hour ? (strange ? "strange" : "usual") : undefined}
              />
            ))}
          </div>
        ))}
        <div className="day hours">
          <span />
          {[0, 6, 12, 18].map((h) => (
            <b key={h}>{h} h</b>
          ))}
        </div>
      </div>
      <div className="ask">
        <label htmlFor="hour">
          Mercredi, quelqu'un l'allume à <output htmlFor="hour">{hour} h</output>
        </label>
        <input
          id="hour"
          type="range"
          min={0}
          max={23}
          value={hour}
          onChange={(e) => setHour(Number(e.target.value))}
        />
        <p className={strange ? "verdict strange" : "verdict"} aria-live="polite">
          {strange ? (
            <>
              <strong>Activité inhabituelle</strong>Ce PC n'est jamais utilisé le mercredi à {hour} h. Vous
              recevez une alerte, avec un bouton « C'était moi » si c'était vous.
            </>
          ) : (
            <>
              <strong>Rien d'étonnant</strong>
              {level === 1 ? "Ça vous arrive parfois à cette heure-là." : "C'est votre heure."} L'événement
              est noté, sans vous déranger pour ça.
            </>
          )}
        </p>
      </div>
    </div>
  );
}
