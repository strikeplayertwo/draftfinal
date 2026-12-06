import { useEffect, useState, useRef } from 'react';
import { flushSync } from 'react-dom';
import { extractFENsFromGames/*, midArrows*/ } from '../tools/generate-fens';
import { Chessboard, PieceDropHandlerArgs, SquareHandlerArgs } from "react-chessboard";
import { Chess, Square } from 'chess.js';
//import moveAudio from './assets/sounds/move.mp3';
//import captureAudio from './assets/sounds/capture.mp3';
import './App.css'
import { workerA, workerB, workerC, workerD } from "./engine/stockfishWorker";
import pgnData from "./assets/twic1326.pgn?raw"; 
//import eliteData from "./assets/lichess_elite_2025-11.pgn?raw";
import { createClient, User } from "@supabase/supabase-js";
import { motion } from 'motion/react';

const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY);
type Arrow = {
  startSquare: Square;
  endSquare: Square;
  color: string;
};
type EvalGraphProps = {
  evals: number[];
  bPosHistory: string[];
  bColors: string[];
  onJumpToMove: (index: number) => void;
};
type ClassicGameResult = {
  id: string;
  user_id: string;
  accuracy: number;
  result: string;
  opening: string;
  created_at: string;
};

type DailyGameResult = {
  id: string;
  user_id: string;
  accuracy: number;
  daily_score: number;
  created_at: string;
};

type RankInfo = {
  today:   { rank: number; total: number };
  week:    { rank: number; total: number };
  allTime: { rank: number; total: number };
} | null;

type UserProgress = {
  level: number;
  small_level: number;
  tier: string;
  openings_level_1: string[];
  openings_level_2: string[];
  openings_level_3: string[];
  openings_level_4: string[];
  unlocked_achievements: string[];
  stakes: string[];
};

type MoveInfo = {
  san: string;
  from: string;
  to: string;
  piece: string;
  eval: number;
  main: boolean;
};

type ClassicGameRoom = {
  id: string;
  code: string;
  host_id: string;
  guest_id: string | null;
  host_username: string | null;
  guest_username: string | null;
  turn: string; // kind of like round status, host or guest
  status: string; // active or finished
  current_fen: string;
  prev_fen: string;
  prev_move: string;
  current_eval: number; // positive host winning negative guest winning
  sudden_death_phase: number; //0 = no 1 = first 2 = second
  //sudden_death_leader: string; instead of this just use current eval
  strikes: number;
  //winner: string; instead of this just have turn be whost or wguest
};

type HPGameRoom = {
  id: string;
  code: string;
  host_id: string;
  guest_id: string | null;
  host_username: string | null;
  guest_username: string | null;
  status: string;
  current_fen: string;
  host_health: number;
  guest_health: number;
  host_mult: number;
  guest_mult: number;
  round_status: string;
  host_move: string;
  guest_move: string;
  host_eval: number;
  guest_eval: number;
  multi_pv: string;
  display_dmg: number;
  display_dmg_after: number;
  dmg_taker: string;
};


const levelUnlocks: Record<number, string[]> = {
  2: ["Random", "French", "Italian", "Queen's Pawn Game"],
  3: ["Caro-Kann", "Queen's Indian Defense", "King's Indian Defense"],
  4: ["Reti", "London System", "Queen's Gambit Declined", "Scotch"],
  5: ["Benoni", "English", "Gruenfeld"],
  6: ["Ruy Lopez", "Catalan", "Sicilian", "Petrov's"],
};

const tierChange: Record<number, string> = {
  5: "Pro", 10: "Hacker", 15: "God", 20: "Mafia Boss", 30: "Yakuza Boss", 40: "Venture Capitalist", 50: "Bead User"
};
//if(userProgress.small_level === 3 || userProgress.small_level === 4 || userProgress.small_level === 6 || userProgress.small_level === 8 || userProgress.small_level === 9 || userProgress.small_level === 19){


function EvalGraph({ evals, bPosHistory, bColors, onJumpToMove }: EvalGraphProps) {
  if (evals.length < 2) return null;

  //console.log("e " + evals.length + " p" + bPosHistory.length + " c" + bColors.length);

  const width = 500;
  const height = 200;

  // clamp evals to 1000
  const clamp = (v: number) => Math.max(-1000, Math.min(1000, v));

  const points = evals.map((e, i) => {
    const x = (i / (evals.length - 1)) * width;
    const y = height / 2 - (clamp(e) / 1000) * (height / 2);
    return `${x},${y}`;
  });

  return (
    <svg width={width} height={height} style={{ background: "#111", marginTop: "1rem" }}>
      <line
        x1={0}
        y1={height / 2}
        x2={width}
        y2={height / 2}
        stroke="#555"
        strokeDasharray="4"
      />
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke="#00ff88"
        strokeWidth={2}
      />
      {bPosHistory.map((_, i) => {
        const x = 
          bPosHistory.length === 1
            ? width / 2
            : ((2 * i + 1) / (bPosHistory.length * 2)) * width;
            //was i and bPos - 1

        const squareSize = 200 / bPosHistory.length;
        return (
          <rect
            key={i}
            x={x - squareSize / 2}
            y={height - 40}
            width={squareSize}
            height={squareSize}
            fill={bColors[i] || "#000"}
            style={{ cursor: "pointer" }}
            onClick={() => onJumpToMove(i)}
          />
        );
      })}
    </svg>
  );
}

const DEFAULT_OPENING_LINES: { opening: string; line_key: string; moves: string }[] = [
  { opening: "Caro-Kann", line_key: "base_line", moves: "1. e4 c6" },
  { opening: "Caro-Kann", line_key: "main_line", moves: "1. e4 c6 2. d4 d5" },

  { opening: "English", line_key: "base_line", moves: "1. c4" },
  { opening: "English", line_key: "agincourt", moves: "1. c4 e6 2. Nf3 d5 3. g3" },
  { opening: "English", line_key: "neo_catalan", moves: "1. c4 e6 2. Nf3 d5 3. g3 Nf6 4. Bg2 Be7 5. O-O" },

  { opening: "French", line_key: "base_line", moves: "1. e4 e6" },
  { opening: "French", line_key: "main_line", moves: "1. e4 e6 2. d4 d5" },
  { opening: "French", line_key: "chigorin", moves: "1. e4 e6 2. Qe2" },  
  { opening: "French", line_key: "steiner", moves: "1. e4 e6 2. c4" },
  { opening: "French", line_key: "alapin_gambit", moves: "1. e4 e6 2. d4 d5 3. Be3" },
  { opening: "French", line_key: "paulsen", moves: "1. e4 e6 2. d4 d5 3. Nc3" },
  { opening: "French", line_key: "tarrasch", moves: "1. e4 e6 2. d4 d5 3. Nd2" },

  { opening: "Sicilian", line_key: "base_line", moves: "1. e4 c5" },
  { opening: "Sicilian", line_key: "Dragon", moves: "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 g6" },
  { opening: "Sicilian", line_key: "sveshnikov", moves: "1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 e5" },
  { opening: "Sicilian", line_key: "scheveningen", moves: "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 e6" },
  { opening: "Sicilian", line_key: "alapin", moves: "1. e4 c5 2. c3" },
  { opening: "Sicilian", line_key: "closed", moves: "1. e4 c5 2. Nc3" },
  { opening: "Sicilian", line_key: "Najdorf", moves: "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6" },
  { opening: "Sicilian", line_key: "Najdorf_English_Attack", moves: "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Be3" },
  { opening: "Sicilian", line_key: "Najdorf_Main_Line", moves: "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Bg5 e6" },
  { opening: "Sicilian", line_key: "Najdorf_Classical", moves: "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Be2" },
  { opening: "Sicilian", line_key: "Dragon_Yugoslav_Attack", moves: "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 g6 6. Be3" },
  { opening: "Sicilian", line_key: "Dragon_Classical", moves: "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 g6 6. Be2" },
  { opening: "Sicilian", line_key: "Dragon_Fianchetto", moves: "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 g6 6. g3" },
  { opening: "Sicilian", line_key: "Dragon_Levenfish", moves: "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 g6 6. f4" },
  { opening: "Sicilian", line_key: "Sveshnikov_Main_Line", moves: "1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 e5 6. Ndb5 d6 7. Bg5 a6 8. Na3 b5" },
  { opening: "Sicilian", line_key: "Scheveningen_Keres_Attack", moves: "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 e6 6. g4" },
  { opening: "Sicilian", line_key: "Scheveningen_English_Attack", moves: "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 e6 6. Be3" },
  { opening: "Sicilian", line_key: "Accelerated_Dragon", moves: "1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4 g6" },
  { opening: "Sicilian", line_key: "Alapin_Barmen_Defense", moves: "1. e4 c5 2. c3 d5 3. exd5 Qxd5 4. d4" },
  { opening: "Sicilian", line_key: "Alapin_Main_Line", moves: "1. e4 c5 2. c3 Nf6" },
  { opening: "Sicilian", line_key: "Alapin_Nc6", moves: "1. e4 c5 2. c3 Nc6 3. d4 cxd4 4. cxd4 d5" },
  { opening: "Sicilian", line_key: "Rossolimo_Attack", moves: "1. e4 c5 2. Nf3 Nc6 3. Bb5" },
  { opening: "Sicilian", line_key: "Rossolimo_Attack_g6", moves: "1. e4 c5 2. Nf3 Nc6 3. Bb5 g6" },
  { opening: "Sicilian", line_key: "Rossolimo_Attack_e6", moves: "1. e4 c5 2. Nf3 Nc6 3. Bb5 e6" },
  { opening: "Sicilian", line_key: "Rossolimo_Attack_d6", moves: "1. e4 c5 2. Nf3 Nc6 3. Bb5 d6" },
  { opening: "Sicilian", line_key: "Rossolimo_Attack_Nf6", moves: "1. e4 c5 2. Nf3 Nc6 3. Bb5 Nf6" },
  { opening: "Sicilian", line_key: "Closed_e6", moves: "1. e4 c5 2. Nc3 e6" },
  { opening: "Sicilian", line_key: "Closed_a6", moves: "1. e4 c5 2. Nc3 a6" },
  { opening: "Sicilian", line_key: "Grand_Prix", moves: "1. e4 c5 2. Nc3 Nc6 3. f4" },
  { opening: "Sicilian", line_key: "Grand_Prix_Accelerated", moves: "1. e4 c5 2. f4 d5" },
  { opening: "Sicilian", line_key: "french", moves: "1. e4 c5 2. Nf3 e6" },
  { opening: "Sicilian", line_key: "taimanov", moves: "1. e4 c5 2. Nf3 e6 3. d4 cxd4 4. Nxd4 Nc6" },
  { opening: "Sicilian", line_key: "taimanov_szen", moves: "1. e4 c5 2. Nf3 e6 3. d4 cxd4 4. Nxd4 Nc6 5. Nb5 d6 6. c4" },
  { opening: "Sicilian", line_key: "paulsen_basman", moves: "1. e4 c5 2. Nf3 e6 3. d4 cxd4 4. Nxd4 Bc5" },

  { opening: "Ruy Lopez", line_key: "base_line", moves: "1. e4 e5 2. Nf3 Nc6 3. Bb5" },
  { opening: "Ruy Lopez", line_key: "closed", moves: "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7" },
  { opening: "Ruy Lopez", line_key: "exchange", moves: "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Bxc6" },
  { opening: "Ruy Lopez", line_key: "open", moves: "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Nxe4" },
  { opening: "Ruy Lopez", line_key: "marshall", moves: "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 O-O 8. c3 d5" },
  { opening: "Ruy Lopez", line_key: "berlin_defense", moves: "1. e4 e5 2. Nf3 Nc6 3. Bb5 Nf6" },
  { opening: "Ruy Lopez", line_key: "classical_defense", moves: "1. e4 e5 2. Nf3 Nc6 3. Bb5 Bc5"},
  { opening: "Ruy Lopez", line_key: "schliemann_defense", moves: "1. e4 e5 2. Nf3 Nc6 3. Bb5" },
  { opening: "Ruy Lopez", line_key: "cozio_defense", moves: "1. e4 e5 2. Nf3 Nc6 3. Bb5 Nge7" },

  { opening: "Scotch", line_key: "base_line", moves: "1. e4 e5 2. Nf3 Nc6 3. d4" }, 
  { opening: "Scotch", line_key: "main_line", moves: "1. e4 e5 2. Nf3 Nc6 3. d4 exd4 4. Nxd4" },   
  { opening: "Scotch", line_key: "steinitz", moves: "1. e4 e5 2. Nf3 Nc6 3. d4 exd4 4. Nxd4 Qh4" },   
  { opening: "Scotch", line_key: "steinitz_modern", moves: "1. e4 e5 2. Nf3 Nc6 3. d4 exd4 4. Nxd4 Qh4 5. Nc3 Bb4" },   
  { opening: "Scotch", line_key: "classical", moves: "1. e4 e5 2. Nf3 Nc6 3. d4 exd4 4. Nxd4 Bc5" },   
  { opening: "Scotch", line_key: "schmidt", moves: "1. e4 e5 2. Nf3 Nc6 3. d4 exd4 4. Nxd4 Nf6" },  
  { opening: "Scotch", line_key: "schmidt_main_line", moves: "1. e4 e5 2. Nf3 Nc6 3. d4 exd4 4. Nxd4 Nf6 5. Nxc6 bxc6" },   

  { opening: "King's Indian Defense", line_key: "base_line", moves: "1. d4 Nf6 2. c4 g6" },
  { opening: "Queen's Pawn Game", line_key: "base_line", moves: "1. d4 d5" },
  { opening: "London System", line_key: "base_line", moves: "1. d4 d5 2. Nf3 Nf6 3. Bf4 c5 4. e3" },
  { opening: "Queen's Indian Defense", line_key: "base_line", moves: "1. d4 Nf6 2. c4 e6 3. Nf3 b6" },

  { opening: "Queen's Gambit Declined", line_key: "base_line", moves: "1. d4 d5 2. c4 e6" },
  { opening: "Queen's Gambit Declined", line_key: "charousek", moves: "1. d4 d5 2. c4 e6 3. Nc3 Be7" },
  { opening: "Queen's Gambit Declined", line_key: "three_knights", moves: "1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Nf3" },
  { opening: "Queen's Gambit Declined", line_key: "ragozin_defense", moves: "1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Nf3 Bb4" },
  { opening: "Queen's Gambit Declined", line_key: "barmen", moves: "1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Nf3 Nbd7" },
  { opening: "Queen's Gambit Declined", line_key: "modern", moves: "1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5" },
  { opening: "Queen's Gambit Declined", line_key: "semi_tarrasch", moves: "1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 c5" },
  { opening: "Queen's Gambit Declined", line_key: "semi_slav", moves: "1. d4 d5 2. c4 e6 3. Nf3 Nf6 4. e3 c6 5. Nbd2" },
  { opening: "Queen's Gambit Declined", line_key: "harrwitz_attack", moves: "1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bf4" },

  { opening: "Gruenfeld", line_key: "base_line", moves: "1. d4 Nf6 2. c4 g6 3. Nc3 d5" },
  { opening: "Gruenfeld", line_key: "exchange", moves: "1. d4 Nf6 2. c4 g6 3. Nc3 d5 4. cxd5 Nxd5 5. e4 Nxc3 6. bxc3 Bg7" },
  { opening: "Gruenfeld", line_key: "russian", moves: "1. d4 Nf6 2. c4 g6 3. Nc3 d5 4. Nf3 Bg7 5. Qb3" },
  { opening: "Gruenfeld", line_key: "petrosian", moves: "1. d4 Nf6 2. c4 g6 3. Nc3 d5 4. Nf3 Bg7 5. Bg5" },
  { opening: "Gruenfeld", line_key: "5_cxd5", moves: "1. d4 Nf6 2. c4 g6 3. Nc3 d5 4. Nf3 Bg7 5. cxd5" },

  { opening: "Reti", line_key: "base_line", moves: "1. Nf3" },
  
  { opening: "Petrov's", line_key: "base_line", moves: "1. e4 e5 2. Nf3 Nf6" },
  { opening: "Petrov's", line_key: "modern", moves: "1. e4 e5 2. Nf3 Nf6 3. d4 exd4 4. e5 Ne4" },
  { opening: "Petrov's", line_key: "paulsen_attack", moves: "1. e4 e5 2. Nf3 Nf6 3. Nxe5 d6 4. Nc4" },
  { opening: "Petrov's", line_key: "classical_karklins_martinovsky", moves: "1. e4 e5 2. Nf3 Nf6 3. Nxe5 d6 4. Nd3" },
  { opening: "Petrov's", line_key: "kaufmann_attack", moves: "1. e4 e5 2. Nf3 Nf6 3. Nxe5 d6 4. Nf3 Nxe4 5. c4" },
  { opening: "Petrov's", line_key: "mason_showalter", moves: "1. e4 e5 2. Nf3 Nf6 3. Nxe5 d6 4. Nf3 Nxe4 5. d4 d5 6. Bd3 Nc6" },
  { opening: "Petrov's", line_key: "marshall", moves: "1. e4 e5 2. Nf3 Nf6 3. Nxe5 d6 4. Nf3 Nxe4 5. d4 d5 6. Bd3 Bd6" },
  
  { opening: "Benoni", line_key: "base_line", moves: "1. d4 Nf6 2. c4 c5" },
  { opening: "Benoni", line_key: "main_line", moves: "1. d4 Nf6 2. c4 c5 3. d5" },
  { opening: "Benoni", line_key: "3_g6", moves: "1. d4 Nf6 2. c4 c5 3. d5 g6 4. Nc3" },
  { opening: "Benoni", line_key: "benko_gambit", moves: "1. d4 Nf6 2. c4 c5 3. d5 b5" },
  { opening: "Benoni", line_key: "czech", moves: "1. d4 Nf6 2. c4 c5 3. d5 e6 4. Nc3" },
  { opening: "Benoni", line_key: "snake", moves: "1. d4 Nf6 2. c4 c5 3. d5 e6 4. Nc3 exd5 5. cxd5 Bd6" },
  { opening: "Benoni", line_key: "kings_pawn", moves: "1. d4 Nf6 2. c4 c5 3. d5 e6 4. Nc3 exd5 5. cxd5 d6 6. e4" },
  { opening: "Benoni", line_key: "pawn_storm", moves: "1. d4 Nf6 2. c4 c5 3. d5 e6 4. Nc3 exd5 5. cxd5 d6 6. e4 g6 7. f4 Bg7" },
  { opening: "Benoni", line_key: "classical", moves: "1. d4 Nf6 2. c4 c5 3. d5 e6 4. Nc3 exd5 5. cxd5 d6 6. e4 g6 7. Nf3" },
  
  { opening: "Catalan", line_key: "base_line", moves: "1. d4 Nf6 2. c4 e6 3. g3" },
  { opening: "Catalan", line_key: "main_line", moves: "1. d4 Nf6 2. c4 e6 3. g3 d5 4. cxd5 exd5 5. Nf3" },
  { opening: "Catalan", line_key: "closed_main_line", moves: "1. d4 Nf6 2. c4 e6 3. g3 d5 4. Bg2 Be7 5. Nf3 O-O 6. O-O dxc4" },
  
  { opening: "Italian", line_key: "base_line", moves: "1. e4 e5 2. Nf3 Nc6 3. Bc4" },
  { opening: "Italian", line_key: "giuoco_piano", moves: "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5" },
  { opening: "Italian", line_key: "giuoco_pianissimo", moves: "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. d3" },
  { opening: "Italian", line_key: "hungarian_defense", moves: "1. e4 e5 2. Nf3 Nc6 3. Bc4 Be7 4. d4" },
  { opening: "Italian", line_key: "two_knights_defense", moves: "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6" },
  { opening: "Italian", line_key: "two_knights_defense_4_Nc3", moves: "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Nc3 Nxe4" },
  { opening: "Italian", line_key: "ulvestad", moves: "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 b5" },
  { opening: "Italian", line_key: "fritz", moves: "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Nd4 6. c3 b5 7. Bf1 Nxd5" },
  { opening: "Italian", line_key: "fried_liver_attack", moves: "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5" },
  { opening: "Italian", line_key: "traxler", moves: "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 Bc5" },
  { opening: "Italian", line_key: "blackburn", moves: "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Na5 6. Bb5+ c6 7. dxc6 bxc6 8. Qf3"},
  { opening: "Italian", line_key: "schilling-kostic_gambit", moves: "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxd4" },
  { opening: "Italian", line_key: "classical", moves: "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6" },
  { opening: "Italian", line_key: "classical_greco_gambit", moves: "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Bd2 Nxe4 8. Bxb4" },
  { opening: "Italian", line_key: "birds_attack", moves: "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. b4 Bb6 6. d3 d6" },
  { opening: "Italian", line_key: "ponziani_steinitz_gambit", moves: "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 Nxe4 5. Bxf7+ Ke7 6. d4" },
];

function App() {
  const [selectedLines, setSelectedLines] = useState<string[]>([]);
  const [practiceLines, setPracticeLines] = useState<string[]>([]);
  const [showLineSelect, setShowLineSelect] = useState(false);
  const [pendingOpening, setPendingOpening] = useState<string>("");
  const [fens, setFens] = useState<string[]>([]);
  const [dailyFens, setDailyFens] = useState<string[]>([]);
  const [dailyBestMoves, setDailyBestMoves] = useState<string[]>([]);
  const [gameStatus, setGameStatus] = useState("Moves played: 0");
  const [movesplayed, setMovesPlayed] = useState(-1);
  const [gameResult, setGameResult] = useState("");
  const [showEffex, setShowEffex] = useState("");
  const [showPopup, setShowPopup] = useState("");
  const [currentStreak, setCurrentStreak] = useState(0);
  const [streakMsg, setStreakMsg] = useState("Current Streak: 0");
  const [highestStreak, setHighestStreak] = useState(0);
  const [bmcounter, setbmcounter] = useState(0);
  const [brilcounter, setbrilcounter] = useState(0);
  const [evalHistory, setEvalHistory] = useState<number[]>([]);
  const [posHistory, setPosHistory] = useState<string[]>([]);
  const [isAnalysisMove, setisAnalysisMove] = useState("real");
  const [showBack2, setShowBack2] = useState(false);
  const [showPosList, setShowPosList] = useState(false);
  const [storeGameResult, setStoreGameResult] = useState("");
  const [fenIndex, setFenIndex] = useState(0);
  const [fiveFens, setFiveFens] = useState<string[]>([]);
  const [DisplayEval, setDisplayEval] = useState("");
  const [DisplayAlerts, setDisplayAlerts] = useState("");
  const [PosList, setPosList] = useState("");
  const chessGameRef = useRef<Chess | null>(null);
  const [fenScores, setFenScores] = useState<number[]>([]);
  const [bPosHistory, setBPosHistory] = useState<string[]>([]);
  const [bColors, setBColors] = useState<string[]>([]);
  const smallGameRef = useRef<Chess | null>(null);
  const [startingEval, setStartingEval] = useState(0);
  const [dif, setDif] = useState(0);
  const [chessPosition, setChessPosition] = useState("");
  const [bigChessPosition, setBigChessPosition] = useState("");
  const [beginPosition, setBeginPosition] = useState("1rk5/8/8/8/4K3/8/8/8 w - - 0 1");
  const [HPPosition, setHPPosition] = useState("rnbkqbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBKQBNR w - - 0 1");
  const [VCPosition, setVCPosition] = useState("rnbkqbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBKQBNR w - - 0 1");
  const [VCBigPosition, setVCBigPosition] = useState("rnbkqbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBKQBNR w - - 0 1");
  const [VCTurn, setVCTurn] = useState<"me" | "opp">("me");
  const [moveFrom, setMoveFrom] = useState('');
  const [oldMove, setOldMove] = useState('');
  const [oldFen, setOldFen] = useState("");
  const tryFenRef = useRef<Chess | null>(null);
  
  const [accuracy, setAccuracy] = useState(100);
  const [screen, setScreen] = useState<"title" | "versusHP" | "versusHPMenu" | "versusCMenu" | "versusC" | "classic" | "daily" | "settings" | "analytics" | "beginner">("title");
  const [streak35Count, setStreak35Count] = useState(0);

  //supabase stuff
  const [user, setUser] = useState<User | null>(null);
  const [gameHistory, setGameHistory] = useState<ClassicGameResult[]>([]);
  const [dailyGameHistory, setDailyGameHistory] = useState<DailyGameResult[]>([]);
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rankInfo, setRankInfo] = useState<RankInfo>(null);
  
  //opening stuff
  const [resolvedFens, setResolvedFens] = useState<string[]>([]);
  const [showOpeningSelect, setShowOpeningSelect] = useState(false);
  const [showStakeSelect, setShowStakeSelect] = useState(false);
  const [gameOpening, setGameOpening] = useState("None");
  const [reqMove, setReqMove] = useState<string>("none");
  const [isChallenge, setIsChallenge] = useState<string>("");
  const [userProgress, setUserProgress] = useState<UserProgress>({
    level: 1, 
    small_level: 1,
    tier: "Noob",
    openings_level_1: ["None"],
    openings_level_2: [],
    openings_level_3: [],
    openings_level_4: [],
    unlocked_achievements: [],
    stakes: []
  });
  const openings = ["None", "Random", "Italian", "French", "Queen's Pawn Game", "Caro-Kann", "Queen's Indian Defense", "King's Indian Defense", "Reti", "London System", "Queen's Gambit Declined", "Scotch", "Gruenfeld", "Benoni", "English", "Petrov's", "Ruy Lopez", "Catalan", "Sicilian"];
  const [practiceEnded, setPracticeEnded] = useState(false);
  const baseLineLengths: Record<string, number> = {"Sicilian": 2, "French": 2, "Caro-Kann": 2, "English": 1, "Scotch": 5, "Ruy Lopez": 5, "King's Indian": 4, "Queen's Pawn Game": 2, "London System": 7, "Queen's Indian": 6, "Queen's Gambit Declined": 4, "Reti": 1, "Petrov's": 4, "Benoni": 4, "Gruenfeld": 6, "Catalan": 5, "Italian": 5 };
  const [started, setStarted] = useState(-2);

  //achievement and stake stuff
  const [rossolimo, setRossolimo] = useState(false);
  const [stake, setStake] = useState<number>(0);
  /*const STAKE_COLORS: Record<number, string> = {
    1: "White", 2: "Red", 3: "Green", 4: "Black", 5: "Blue", 6: "Purple", 7: "Orange", 8: "Gold"
  };*/
  const STAKE_COLORS = ["White", "Red", "Green", "Black", "Blue", "Purple", "Orange", "Gold"];

  //newer stuff
  const [nonePV, setNonePV] = useState<string>("");
  const [stockEval, setStockEval] = useState<number>();
  const [showVersusSelect, setShowVersusSelect] = useState(false);

  //beginner mode
  const [phase, setPhase] = useState<number>(0);
  const [checkCount, setCheckCount] = useState<number>(0);
  const [errorPhase, setErrorPhase] = useState<number>(0);
  const [isBeginFirstMove, setIsBeginFirstMove] = useState<boolean>(true);
  const [beginText, setBeginText] = useState<string>("");
  const beginPositionRef = useRef("");

  //versusHP
  const [HPGameRoom, setHPGameRoom] = useState<HPGameRoom | null>(null);
  const [isHost, setIsHost] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [multiplayerError, setMultiplayerError] = useState("");
  const [myMult, setMyMult] = useState<number>(1.0);
  const [oppMult, setOppMult] = useState<number>(1.0);
  const [myName, setMyName] = useState<string>("");
  const [multiPV, setMultiPV] = useState<string>("");
  const [myWin, setMyWin] = useState<number>(0.0);
  const [oppWin, setOppWin] = useState<number>(0.0);
  const [resultPhase, setResultPhase] = useState<number>(0);
  const [myMultColor, setMyMultColor] = useState<number>(1);
  const [oppMultColor, setOppMultColor] = useState<number>(1);

  //versus Classic
  const [ClassicGameRoom, setClassicGameRoom] = useState<ClassicGameRoom | null>(null);

  const MULT_COLORS: Record<number, string> = {
    1: 'rgba(50, 0, 200, 1)', 2: 'rgb(147, 0, 200)', 3: 'rgb(197, 0, 200)', 4: 'rgb(200, 110, 0)'
  };
  
  const nonePVRef = useRef(nonePV);
  useEffect(() => {
    nonePVRef.current = nonePV;
  }, [nonePV]);

  const stockEvalRef = useRef(stockEval);
  useEffect(() => {
    stockEvalRef.current = stockEval;
  }, [stockEval]);

  const multiPVRef = useRef(multiPV);
  useEffect(() => {
    multiPVRef.current = multiPV;
  }, [multiPV]);

  let isPinkMode = true; // fix

  type OpeningLine = {
    line_key: string;
    moves: string;
    source_line_key?: string | null;
  };

  const [openingLines, setOpeningLines] = useState<Record<string, OpeningLine[]>>({});

  async function fetchAllOpeningLines(){
    if(!user) return;
    const { data, error } = await supabase
      .from("opening_lines")
      .select("opening, line_key, moves")
      .eq("user_id", user.id);

    if(error){
      console.error("Failed to fetch opening lines:", error);
      return;
    }

    const existingKeys = new Set(
      (data ?? []).map(row => `${row.opening}__${row.line_key}`)
    );

    const missingLines = DEFAULT_OPENING_LINES.filter(
      l => !existingKeys.has(`${l.opening}__${l.line_key}`)
    );

    if(missingLines.length > 0){
      console.log("missing lines " + JSON.stringify(missingLines));
      console.log(`Adding ${missingLines.length} missing lines for user`);
      const { error: insertError } = await supabase
        .from("opening_lines")
        .insert(missingLines.map(l => ({ ...l, user_id: user!.id })));

      if(insertError){
        console.error("Failed to insert missing lines:", insertError);
      }
    }

    const allLines = [
      ...(data ?? []),
      ...missingLines.map(l => ({ opening: l.opening, line_key: l.line_key, moves: l.moves }))
    ];
    const grouped: Record<string, OpeningLine[]> = {};
    for(const row of allLines){
      if(!grouped[row.opening]) grouped[row.opening] = [];
      grouped[row.opening].push({ line_key: row.line_key, moves: row.moves });
    }
    setOpeningLines(grouped);
  }

  useEffect(() => {
    if(!user) return;
    if(started > -1) fetchAllOpeningLines();
    //benchmarkWorker();
  }, [user]);

  /*async function benchmarkWorker() {
    const testFens = [
      "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1",
      "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3",
      "r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R b KQkq - 0 6",
    ];
    const depth = 10;
    const runs = 5;

    // Benchmark getBestLine
    const t1 = performance.now();
    for (let i = 0; i < runs; i++) {
      for (const fen of testFens) {
        const bestLine = await workerD.getEval(fen, depth);
        //console.log("bL " + fen + " e" + bestLine.cp);
      }
    }
    const bestLineTime = performance.now() - t1;

    // Benchmark getEval
    const t2 = performance.now();
    for (let i = 0; i < runs; i++) {
      for (const fen of testFens) {
        const theEval = await workerD.getBestLine(fen, depth);
        //console.log(fen + " e" + theEval);
      }
    }
    const evalTime = performance.now() - t2;

    console.log(`getBestLine: ${(bestLineTime / (runs * testFens.length)).toFixed(0)}ms avg`);
    console.log(`getEval:     ${(evalTime / (runs * testFens.length)).toFixed(0)}ms avg`);
  }*/

  useEffect(() => {
    if(!user) return; // don't fetch if not logged in

    async function fetchGameHistory(){
      if(!user) return;
      const { data } = await supabase
        .from("classic_game_results")
        .select()
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });
      if(data) setGameHistory(data);
    }

    async function fetchDailyGameHistory(){
      if(!user) return;
      const { data } = await supabase
        .from("daily_game_results")
        .select()
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });
      if(data) setDailyGameHistory(data);
    }

    async function fetchProgress(){
      const { data, error } = await supabase
        .from("user_progress")
        .select("level, small_level, tier, openings_level_1, openings_level_2, openings_level_3, openings_level_4, unlocked_achievements, stakes")
        .eq("user_id", user!.id)
        .single();

      if(error || !data){
        // First time user — create their row
        await supabase.from("user_progress").insert({
          user_id: user!.id,
          level: 1,
          small_level: 1,
          tier: "Noob",
          openings_level_1: ["None"],
          openings_level_2: [],
          openings_level_3: [],
          openings_level_4: [],
          unlocked_achievements: [],
          stakes: []
        });
      }else{
        setUserProgress(data);
      }
    }

    fetchGameHistory();
    fetchDailyGameHistory();
    fetchProgress();
    
    /*async function processMidArrows(debug: number){
      //console.log("starting midArrows processing" + debug);
      for(const opening of openings){
        const opLines: Record<string, string[]> = {};
        if(opening === "Random" || opening === "None") continue;
        const opMoves = await getMovesForOpening(opening, 3000)
        const lines = await supabase
          .from("opening_lines")
          .select("line_key, moves")
          .filter("line_key", "not.ilike", "%challenge%")
          .eq("opening", opening);
        for(const line of lines.data || []){
          //console.log("Processing line: " + line.line_key + " with moves: " + line.moves);*/
          //const moves = line.moves.replace(/\d+\.\s*/g, "").trim().split(/\s+/).filter(Boolean);
          /*if(moves.length > 0){
            const lineMoves = await midArrows(opMoves, moves, opening);
            opLines[line.line_key] = lineMoves;
          }
        }
        console.log(opening);
        console.log(JSON.stringify(opLines));
      }
      //console.log("done midArrows processing");
    }

    async function generateLineMoves(){
      const opLines: Record<string, string[]> = {};
      for(const opening of openings){
        if(opening === "Random" || opening === "None") continue;
        const opString = opening.toLowerCase() + ".";
        const opMoves = await getMovesForOpening(opening, 3000)
        const lines = await supabase
          .from("opening_lines")
          .select("line_key, moves")
          .filter("line_key", "not.ilike", "%challenge%")
          .eq("opening", opening);
        for(const line of lines.data || []){
          //console.log("Processing line: " + line.line_key + " with moves: " + line.moves);*/
          //const moves = line.moves.replace(/\d+\.\s*/g, "").trim().split(/\s+/).filter(Boolean);
          /*if(moves.length > 0){
            const lineMoves = await midArrows(opMoves, moves, opening);
            const lineString = opString + line.line_key;
            opLines[lineString] = lineMoves;
          }
        }
      }
      console.log(JSON.stringify(opLines));
    }*/

    setStarted(started + 1);
    if(started > 0){
      console.log(started);
      //processMidArrows(started)
      //console.log("startingz");
      //generateLineMoves();
    }else{
      console.log("no" + started);
    }
  }, [user]);

  useEffect(() => {
    // 1. Get initial session on mount/relog
    supabase.auth.getSession().then(({ data: { session } }) => {
      const currentUser = session?.user ?? null;
      setUser(currentUser);
      
      if (currentUser?.user_metadata?.display_name) {
        console.log("Welcome back:", currentUser.user_metadata.display_name);
        setMyName(currentUser.user_metadata.display_name);
      }
    });

    // 2. Listen for auth state changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const currentUser = session?.user ?? null;
      setUser(currentUser);
    });

    return () => subscription.unsubscribe();
  }, []);

  async function signInWithEmail(email: string, password: string) {
    const { data, error } = await supabase.auth.signInWithPassword({ 
      email, 
      password 
    });

    if (error) {
      console.error("Sign in error:", error.message);
      return;
    }
    // Successfully signed in
    console.log("Logged in user:", data.user);
    
    const displayName = data.user?.user_metadata?.display_name;
    if (displayName) {
      console.log(`Welcome back, ${displayName}!`);
      setMyName(displayName);
    }else{
      console.log("no username");
    }
  }

  async function signUpWithEmail(email: string, password: string, displayName: string) {
    if (!displayName || displayName.trim() === "") {
      console.error("Display name is required.");
      return;
    }

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          display_name: displayName.trim(),
        },
      },
    });

    if (error) {
      console.error("Sign up error:", error.message);
    } else {
      console.log("User created:", data.user);
    }
  }

  async function signOut() {
    await supabase.auth.signOut();
  }

  function generateCode(): string {
    return Math.random().toString(36).substring(2, 8).toUpperCase();
  }

  type VersusMode = "hp" | "classic";

  const VERSUS_CONFIG = {
    hp: {
      table: "hp_game_rooms",
      setRoom: setHPGameRoom,
      menuScreen: "versusHPMenu",
      joinScreen: "versusHP",
      activeScreen: "versusHP",
      onUpdate: (room: any) => {
        if (room.current_fen !== null) setHPPosition(room.current_fen);
      },
    },
    classic: {
      table: "classic_game_rooms",
      setRoom: setClassicGameRoom,
      menuScreen: "versusCMenu",
      joinScreen: "versusC",
      activeScreen: "versusC",
      onUpdate: (room: any) => {
        if (room.current_fen !== null) setVCBigPosition(room.current_fen);
      },
    },
  } as const;

  async function createRoom(mode: VersusMode) {
    if (!user) return;
    const config = VERSUS_CONFIG[mode];
    const code = generateCode();

    const { data, error } = await supabase
      .from(config.table)
      .insert({
        code,
        host_id: user.id,
        host_username: myName,
        status: "waiting",
      })
      .select()
      .single();

    if (error) { console.error(error); return; }

    config.setRoom(data);
    setIsHost(true);
    setScreen(config.menuScreen);
    subscribeToRoom(data.id, mode);
  }

  // Clock state
  const [myClock, setMyClock] = useState(300);
  const [opponentClock, setOpponentClock] = useState(300);
  const clockRef = useRef(300);
  const opponentClockRef = useRef(300);
  const clockIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Game loop control
  const gameLoopRef = useRef(false);

  // Presence channel for syncing clocks
  const presenceChannelRef = useRef<any>(null);

  function stopMyClock() {
    if (clockIntervalRef.current) clearInterval(clockIntervalRef.current);
  }

  function startMyClock() {
    clockRef.current = 300;
    setMyClock(300);
    stopMyClock();

    clockIntervalRef.current = setInterval(async () => {
      clockRef.current -= 1;
      setMyClock(clockRef.current);

      // Broadcast clock to opponent
      presenceChannelRef.current?.track({ clock: clockRef.current });

      if (clockRef.current <= 0) {
        stopMyClock();
        // Handle time out here
      }
    }, 1000);
  }

  function setupPresence(roomId: string) {
    const channel = supabase.channel(`presence:${roomId}`, {
      config: { presence: { key: user!.id } }
    });

    // Track opponent clock locally and decrement it ourselves
    const opponentClockIntervalRef = { current: null as ReturnType<typeof setInterval> | null };

    channel
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState();
        const opponentId = isHost ? gameRoomRef.current?.guest_id : gameRoomRef.current?.host_id;
        if (!opponentId || !state[opponentId]) return;
        
        const opponentState = state[opponentId][0] as any;
        const opponentClock = opponentState.clock ?? 300;
        
        // Update opponent clock and restart local decrement
        setOpponentClock(opponentClock);
        opponentClockRef.current = opponentClock;

        // Clear existing interval and start a new one
        if (opponentClockIntervalRef.current) {
          clearInterval(opponentClockIntervalRef.current);
        }
        opponentClockIntervalRef.current = setInterval(() => {
          opponentClockRef.current -= 1;
          setOpponentClock(prev => Math.max(0, prev - 1));
          if (opponentClockRef.current <= 0) {
            clearInterval(opponentClockIntervalRef.current!);
          }
        }, 1000);
      })
      .subscribe();

    presenceChannelRef.current = channel;
  }

  const gameRoomRef = useRef<HPGameRoom | null>(null);
  const VCGameRoomRef = useRef<ClassicGameRoom | null>(null);
  const myMoveSubmittedRef = useRef(false);
  const myMoveRef = useRef<string>("");
  const opponentMoveRef = useRef<string>("");
  const myEvalSubmittedRef = useRef(false);
  const myEvalRef = useRef<number>(10000);
  const opponentEvalRef = useRef<number>(10000);

  // Keep gameRoomRef in sync with gameRoom state
  useEffect(() => {
    gameRoomRef.current = HPGameRoom;
  }, [HPGameRoom]);

  useEffect(() => {
    VCGameRoomRef.current = ClassicGameRoom;
  }, [ClassicGameRoom]);

  function waitUntil(condition: () => boolean, interval = 50): Promise<void> {
    return new Promise(resolve => {
      const check = setInterval(() => {
        if (condition()) {
          clearInterval(check);
          resolve();
        }
      }, interval);
    });
  }
  async function startGameLoop() {
    let daFens = [""];
    if (isHost) {
      daFens = await getFENsForOpening("None");
      setFens(daFens);
    }
    if (gameLoopRef.current) return;
    gameLoopRef.current = true;

    while (gameLoopRef.current) {
      if (!HPGameRoom) break;
      const currentRoom = gameRoomRef.current ?? HPGameRoom;
      if (!currentRoom) break;
      if (currentRoom.host_health <= 0 || currentRoom.guest_health <= 0) break;

      // Reset round submission tracking
      myMoveSubmittedRef.current = false;
      myMoveRef.current = "";
      opponentMoveRef.current = "";
      myEvalSubmittedRef.current = false;
      myEvalRef.current = 10000;
      opponentEvalRef.current = 10000;

      if (isHost) {
        // Host picks position and syncs to Supabase
        console.log(fens.length + " " + daFens.length);
        let fen = fens[Math.floor(Math.random() * fens.length)];
        if(fens.length === 0) fen = daFens[Math.floor(Math.random() * daFens.length)];
        await supabase
          .from("hp_game_rooms")
          .update({ current_fen: fen, round_status: "playing", host_move: "", guest_move: "" })
          .eq("id", gameRoomRef.current!.id)
      }
      console.log("done");

      // Wait for fen to be synced
      await waitUntil(() => !!gameRoomRef.current?.current_fen && gameRoomRef.current?.round_status === "playing");
      setDisplayEval("");
      const fen = gameRoomRef.current!.current_fen;
      setResultPhase(0);

      const newGame = new Chess(fen);
      if (fen.includes('w')) {
        const square = newGame.findPiece({ type: 'k', color: 'w' });
        setHPSquares({
          [square[0]]: {
            backgroundColor: 'rgba(255,0,0,0.2)'
          }
        });
      }else{
        const square =newGame.findPiece({ type: 'k', color: 'b' });
        setHPSquares({
          [square[0]]: {
            backgroundColor: 'rgba(255,0,0,0.2)'
          }
        });
      }
      setHPArrows([]);
      chessGameRef.current = newGame;
      setHPPosition(newGame.fen());
      setOldFen(newGame.fen());

      // Wait 5 seconds before starting clock
      await new Promise(resolve => setTimeout(resolve, 5000));
      startMyClock();

      // Wait until this player has made their move
      await waitUntil(() => myMoveSubmittedRef.current);
      stopMyClock();
      setHPSquares(prev => {
        const newSquareStyles = {
          ...prev
        };
        newSquareStyles[myMoveRef.current.substring(0, 2)] = {
          backgroundColor: 'rgba(255,0,0,0.2)'
        };
        newSquareStyles[myMoveRef.current.substring(2, 4)] = {
          backgroundColor: 'rgba(255,0,0,0.2)'
        };
        return newSquareStyles;
      });

      setHPArrows(prev => 
        [...prev, {startSquare: myMoveRef.current.substring(0, 2) as Square,
          endSquare: myMoveRef.current.substring(2, 4) as Square,
          color: 'rgba(255,0,0,0.2)',
        }]
      )

      // Sync my move to Supabase
      const myMoveField = isHost ? "host_move" : "guest_move";
      await supabase
        .from("hp_game_rooms")
        .update({ [myMoveField]: myMoveRef.current })
        .eq("id", currentRoom.id);

      // Wait for opponent's move to appear in Supabase
      await waitUntil(() => {
        const r = gameRoomRef.current;
        if (!r) return false;
        const opponentMove = isHost ? r.guest_move : r.host_move;
        console.log(opponentMove);
        return !!opponentMove && opponentMove !== "";
      });

      let myEval = 10000;
      let oppEval = 10000;
      if(isHost){
        const chessGame = chessGameRef.current;
        chessGame.load(gameRoomRef.current!.current_fen);
        console.log("chessfen" + chessGame.fen() + " hostmove" + gameRoomRef.current!.host_move + " backupmove " + myMoveRef.current);
        const usedMove = gameRoomRef.current!.host_move !== "" ? gameRoomRef.current!.host_move : myMoveRef.current;
        console.log(usedMove);
        try{
          chessGame.move({
            from: usedMove.substring(0,2), 
            to: usedMove.substring(2,4), 
            promotion: 'q'
          })
        }catch (e){
          console.error(e);
        }
        console.log("GETTING EVAL" + chessGame.fen());
        try {
          myEval = -1 * await workerD.getEval(chessGame.fen(), 20);
        } catch (e) {
          console.error(e);
        }
        console.log("SUBMITTING EVAL" + myEval);
        if(gameRoomRef.current!.guest_move == gameRoomRef.current!.host_move){
          oppEval = myEval;
        }else{
          console.log("MOVES DIFFERENT");
          chessGame.load(gameRoomRef.current!.current_fen);
          console.log("chessfen" + chessGame.fen());
          try{
            chessGame.move({
              from: gameRoomRef.current!.guest_move.substring(0,2), 
              to: gameRoomRef.current!.guest_move.substring(2,4), 
              promotion: 'q'
            })
          }catch (e){
            console.log(e);
          }
          console.log("GETTING EVAL" + chessGame.fen());
          try {
            oppEval = -1 * await workerC.getEval(chessGame.fen(), 20);
          } catch (e) {
            console.log(e);
          }
        }
        console.log("SUBMITTING EVAL" + oppEval);
        console.log("my eval:", myEval, "opponent eval:", oppEval);
        setMyWin(Math.round(1000 * getWinProbability(myEval)) / 10);
        setOppWin(Math.round(1000 * getWinProbability(oppEval)) / 10);
        let dmg = myEval - oppEval;
        console.log("OLD DMG: " + dmg);
        if (dmg != 0) dmg = Math.round(10 * calculateWinProbDiff(Math.min(myEval, oppEval), Math.max(myEval, oppEval)));
        console.log("NEW DMG: " + dmg);
        const winner = (dmg > 0 && myEval - oppEval > 0) ? "me" : (dmg > 0 && myEval - oppEval < 0) ? "opp" : "none";
        console.log("dmg before mult: " + dmg + " winner: " + winner);
        const dmgBeforeMult = Math.round(dmg);
        if (winner === "me"){
          dmg = Math.round(dmg * gameRoomRef.current!.host_mult);
        } else if (winner === "opp"){
          dmg = Math.round(dmg * gameRoomRef.current!.guest_mult);
        }
        console.log("dmg after mult: " + dmg);
        const hostDamage = isHost ? (winner === "me" ? 0 : dmg) : (winner === "me" ? dmg : 0);
        const guestDamage = isHost ? (winner === "me" ? dmg : 0) : (winner === "me" ? 0 : dmg);
        await waitUntil(() => {
          return multiPVRef.current !== "";
        });
        setMultiPV("");
        const newHostHealth = Math.max(0, (gameRoomRef.current?.host_health ?? 1000) - Math.round(Math.abs(hostDamage)));
        const newGuestHealth = Math.max(0, (gameRoomRef.current?.guest_health ?? 1000) - Math.round(Math.abs(guestDamage)));
        if (winner === "me"){
          await supabase
            .from("hp_game_rooms")
            .update({ 
              host_mult: gameRoomRef.current!.host_mult + 0.5, 
              display_dmg: dmgBeforeMult, 
              display_dmg_after: dmg, 
              dmg_taker: "guest", 
              host_eval: myEval, 
              guest_eval: oppEval,
              host_health: newHostHealth,
              guest_health: newGuestHealth,
              round_status: "results",
              multi_pv: multiPVRef.current
             })
            .eq("id", currentRoom.id);
        }else if (winner === "opp"){
          await supabase
            .from("hp_game_rooms")
            .update({ 
              guest_mult: gameRoomRef.current!.guest_mult + 0.5,
              display_dmg: dmgBeforeMult, 
              display_dmg_after: dmg, 
              dmg_taker: "host",
              host_eval: myEval, 
              guest_eval: oppEval,
              host_health: newHostHealth,
              guest_health: newGuestHealth,
              round_status: "results",
              multi_pv: multiPVRef.current
            })
            .eq("id", currentRoom.id);
        }else{
          await supabase
            .from("hp_game_rooms")
            .update({ 
              host_mult: gameRoomRef.current!.host_mult + 0.25,
              guest_mult: gameRoomRef.current!.guest_mult + 0.25,
              display_dmg: 0,
              display_dmg_after: 0,
              dmg_taker: "none",
              host_eval: myEval, 
              guest_eval: oppEval,
              host_health: newHostHealth,
              guest_health: newGuestHealth,
              round_status: "results",
              multi_pv: multiPVRef.current
             })
            .eq("id", currentRoom.id);
        }

      }else{
        // guest: wait for evals to appear
        await waitUntil(() => {
          const r = gameRoomRef.current;
          if (!r) return false;
          oppEval = r.host_eval;
          return !!oppEval && oppEval !== 10000;
        });
        await waitUntil(() => {
          const r = gameRoomRef.current;
          if (!r) return false;
          myEval = r.guest_eval;
          return !!myEval && myEval !== 10000;
        });
        console.log("my eval:", myEval, "opponent eval:", oppEval);
        setMyWin(Math.round(1000 * getWinProbability(myEval)) / 10);
        setOppWin(Math.round(1000 * getWinProbability(oppEval)) / 10);
      }

      // Both players wait for health update
      console.log("trying to wait for results " + gameRoomRef.current);
      if (isHost) { // no idea what this does, just seeing if this fixes bug
        await waitUntil(() => gameRoomRef.current!.round_status === "results");
      } else {
        await waitUntil(() => gameRoomRef.current?.round_status === "results");
      }
      console.log("NOW RESULTS");

      /*setShowEffex(winner === "me" ? `✅ +${dmg} damage!` : `❌ -${dmg} HP`);
      stopEffex();*/
      const oppMove = isHost ? gameRoomRef.current!.guest_move : gameRoomRef.current!.host_move
      console.log("multipv is " + gameRoomRef.current!.multi_pv);
      setDisplayEval(gameRoomRef.current!.multi_pv);
      setHPSquares(prev => {
        const newSquareStyles = {
          ...prev
        };
        newSquareStyles[oppMove.substring(0, 2)] = {
          backgroundColor: 'rgba(255,0,0,0.2)'
        };
        newSquareStyles[oppMove.substring(2, 4)] = {
          backgroundColor: 'rgba(255,0,0,0.2)'
        };
        return newSquareStyles;
      });
      const bestMove = gameRoomRef.current!.multi_pv.split(" ")[1];
      console.log("bestmove " + bestMove);
      //console.log("my eval " + myEvalRef.current + " opp " + opponentEvalRef.current);
      if (bestMove === myMoveRef.current || bestMove === oppMove) {
        if (myEval > oppEval) { //my green arrow, opponent's red arrow
          setHPArrows([
            {startSquare: myMoveRef.current.substring(0, 2) as Square,
            endSquare: myMoveRef.current.substring(2, 4) as Square,
            color: 'rgb(0,255,55)',
            },{
              startSquare: oppMove.substring(0, 2) as Square,
            endSquare: oppMove.substring(2, 4) as Square,
            color: 'rgba(255,0,0,0.2)',
            }
          ])
        } else if (myEval < oppEval){ //my red arrow, opponent's green arrow
          setHPArrows(prev => 
            [...prev, {startSquare: oppMove.substring(0, 2) as Square,
            endSquare: oppMove.substring(2, 4) as Square,
            color: 'rgb(0,255,55)',
          }]
        )
        } else { //one or two green arrows
          if (myMoveRef.current == oppMove) {
            setHPArrows([
              {startSquare: myMoveRef.current.substring(0, 2) as Square,
              endSquare: myMoveRef.current.substring(2, 4) as Square,
              color: 'rgb(0,255,55)',
              }
            ])
          } else {
            setHPArrows([
              {startSquare: myMoveRef.current.substring(0, 2) as Square,
              endSquare: myMoveRef.current.substring(2, 4) as Square,
              color: 'rgb(0,255,55)',
              },{
                startSquare: oppMove.substring(0, 2) as Square,
              endSquare: oppMove.substring(2, 4) as Square,
              color: 'rgb(0,255,55)',
              }
            ])
          }
        }
      } else { //green arrow, one or two red arrows
        setHPArrows(prev => 
          [...prev, {startSquare: bestMove.substring(0, 2) as Square,
          endSquare: bestMove.substring(2, 4) as Square,
          color: 'rgb(0,255,55)',
          }]
        )
        if (myMoveRef.current != oppMove) {
          setHPArrows(prev => 
            [...prev, {startSquare: oppMove.substring(0, 2) as Square,
            endSquare: oppMove.substring(2, 4) as Square,
            color: 'rgba(255,0,0,0.2)',
            }]
          )
        }   
      }
      /*if(myMoveRef.current !== bestMove) {
        setHPArrows(prev => 
          [...prev, {startSquare: bestMove.substring(0, 2) as Square,
          endSquare: bestMove.substring(2, 4) as Square,
          color: 'rgb(0,255,55)',
          }]
        )
        //check whose eval is higher instead of which move equals bestmove
      }else{ //just bestmove & mymove
        setHPArrows([
          {startSquare: myMoveRef.current.substring(0, 2) as Square,
          endSquare: myMoveRef.current.substring(2, 4) as Square,
          color: 'rgb(0,255,55)',
          }
        ])
      }
      if(myMoveRef.current !== oppMove && bestMove !== oppMove){
        setHPArrows(prev => 
          [...prev, {startSquare: oppMove.substring(0, 2) as Square,
            endSquare: oppMove.substring(2, 4) as Square,
            color: 'rgba(255,0,0,0.2)',
          }]
        )
      }*/

      await new Promise(resolve => setTimeout(resolve, 10000)); //wait for new round

      // Check if game over
      const latest = gameRoomRef.current;
      if ((latest?.host_health ?? 1000) <= 0 || (latest?.guest_health ?? 1000) <= 0) {
        if (isHost) {
          await supabase
            .from("hp_game_rooms")
            .update({ status: "finished" })
            .eq("id", currentRoom.id);
        }
        break;
      }
    }

    gameLoopRef.current = false;
  }

  async function startClassicGameLoop() {
    let daFens = [""];
    if (isHost) {
      daFens = await getFENsForOpening("None");
      setFens(daFens);
    }
    if (gameLoopRef.current) return;
    gameLoopRef.current = true;

    while (gameLoopRef.current) {
      if (!ClassicGameRoom) break;
      const currentRoom = VCGameRoomRef.current ?? ClassicGameRoom;
      if (!currentRoom) break;
      if (currentRoom.status != "finished") {
        console.log("breaking because winner is " + currentRoom.turn);
        break;
      }

      // Reset round submission tracking
      myMoveSubmittedRef.current = false;
      myMoveRef.current = "";
      opponentMoveRef.current = "";

      if (isHost) {
        // call function to find position near eval and set 
        console.log(fens.length + " " + daFens.length);
        let fen = fens[Math.floor(Math.random() * fens.length)];
        if(fens.length === 0) fen = daFens[Math.floor(Math.random() * daFens.length)];
        const roundStatus = gameRoomRef.current!.round_status == "playinghost" || gameRoomRef.current!.round_status == null ? "playingguest" : "playinghost";
        await supabase // guest goes first
          .from("classic_game_rooms")
          .update({ current_fen: fen, round_status: roundStatus, host_move: "", guest_move: "" })
          .eq("id", gameRoomRef.current!.id)
      }
      console.log("done");

      // Wait for fen to be synced
      await waitUntil(() => !!gameRoomRef.current?.current_fen && gameRoomRef.current?.round_status === "playing");
      setDisplayEval("");
      const fen = gameRoomRef.current!.current_fen;
      setResultPhase(0);

      const newGame = new Chess(fen);
      if (fen.includes('w')) {
        const square = newGame.findPiece({ type: 'k', color: 'w' });
        setHPSquares({
          [square[0]]: {
            backgroundColor: 'rgba(255,0,0,0.2)'
          }
        });
      }else{
        const square =newGame.findPiece({ type: 'k', color: 'b' });
        setHPSquares({
          [square[0]]: {
            backgroundColor: 'rgba(255,0,0,0.2)'
          }
        });
      }
      setHPArrows([]);
      chessGameRef.current = newGame;
      setHPPosition(newGame.fen());
      setOldFen(newGame.fen());

      // Wait 5 seconds before starting clock
      await new Promise(resolve => setTimeout(resolve, 5000));
      startMyClock();

      // Wait until this player has made their move
      await waitUntil(() => myMoveSubmittedRef.current);
      stopMyClock();
      setHPSquares(prev => {
        const newSquareStyles = {
          ...prev
        };
        newSquareStyles[myMoveRef.current.substring(0, 2)] = {
          backgroundColor: 'rgba(255,0,0,0.2)'
        };
        newSquareStyles[myMoveRef.current.substring(2, 4)] = {
          backgroundColor: 'rgba(255,0,0,0.2)'
        };
        return newSquareStyles;
      });

      setHPArrows(prev => 
        [...prev, {startSquare: myMoveRef.current.substring(0, 2) as Square,
          endSquare: myMoveRef.current.substring(2, 4) as Square,
          color: 'rgba(255,0,0,0.2)',
        }]
      )

      // Sync my move to Supabase
      const myMoveField = isHost ? "host_move" : "guest_move";
      await supabase
        .from("hp_game_rooms")
        .update({ [myMoveField]: myMoveRef.current })
        .eq("id", currentRoom.id);

      // Wait for opponent's move to appear in Supabase
      await waitUntil(() => {
        const r = gameRoomRef.current;
        if (!r) return false;
        const opponentMove = isHost ? r.guest_move : r.host_move;
        console.log(opponentMove);
        return !!opponentMove && opponentMove !== "";
      });


      let myEval = 10000;
      let oppEval = 10000;
      if(isHost){
        const chessGame = chessGameRef.current;
        chessGame.load(gameRoomRef.current!.current_fen);
        console.log("chessfen" + chessGame.fen() + " hostmove" + gameRoomRef.current!.host_move + " backupmove " + myMoveRef.current);
        const usedMove = gameRoomRef.current!.host_move !== "" ? gameRoomRef.current!.host_move : myMoveRef.current;
        console.log(usedMove);
        try{
          chessGame.move({
            from: usedMove.substring(0,2), 
            to: usedMove.substring(2,4), 
            promotion: 'q'
          })
        }catch (e){
          console.error(e);
        }
        console.log("GETTING EVAL" + chessGame.fen());
        try {
          myEval = -1 * await workerD.getEval(chessGame.fen(), 20);
        } catch (e) {
          console.error(e);
        }
        console.log("SUBMITTING EVAL" + myEval);
        if(gameRoomRef.current!.guest_move == gameRoomRef.current!.host_move){
          oppEval = myEval;
        }else{
          console.log("MOVES DIFFERENT");
          chessGame.load(gameRoomRef.current!.current_fen);
          console.log("chessfen" + chessGame.fen());
          try{
            chessGame.move({
              from: gameRoomRef.current!.guest_move.substring(0,2), 
              to: gameRoomRef.current!.guest_move.substring(2,4), 
              promotion: 'q'
            })
          }catch (e){
            console.log(e);
          }
          console.log("GETTING EVAL" + chessGame.fen());
          try {
            oppEval = -1 * await workerC.getEval(chessGame.fen(), 20);
          } catch (e) {
            console.log(e);
          }
        }
        console.log("SUBMITTING EVAL" + oppEval);
        console.log("my eval:", myEval, "opponent eval:", oppEval);
        setMyWin(Math.round(1000 * getWinProbability(myEval)) / 10);
        setOppWin(Math.round(1000 * getWinProbability(oppEval)) / 10);
        let dmg = myEval - oppEval;
        console.log("OLD DMG: " + dmg);
        if (dmg != 0) dmg = Math.round(10 * calculateWinProbDiff(Math.min(myEval, oppEval), Math.max(myEval, oppEval)));
        console.log("NEW DMG: " + dmg);
        const winner = (dmg > 0 && myEval - oppEval > 0) ? "me" : (dmg > 0 && myEval - oppEval < 0) ? "opp" : "none";
        console.log("dmg before mult: " + dmg + " winner: " + winner);
        const dmgBeforeMult = Math.round(dmg);
        if (winner === "me"){
          dmg = Math.round(dmg * gameRoomRef.current!.host_mult);
        } else if (winner === "opp"){
          dmg = Math.round(dmg * gameRoomRef.current!.guest_mult);
        }
        console.log("dmg after mult: " + dmg);
        const hostDamage = isHost ? (winner === "me" ? 0 : dmg) : (winner === "me" ? dmg : 0);
        const guestDamage = isHost ? (winner === "me" ? dmg : 0) : (winner === "me" ? 0 : dmg);
        await waitUntil(() => {
          return multiPVRef.current !== "";
        });
        setMultiPV("");
        const newHostHealth = Math.max(0, (gameRoomRef.current?.host_health ?? 1000) - Math.round(Math.abs(hostDamage)));
        const newGuestHealth = Math.max(0, (gameRoomRef.current?.guest_health ?? 1000) - Math.round(Math.abs(guestDamage)));
        if (winner === "me"){
          await supabase
            .from("hp_game_rooms")
            .update({ 
              host_mult: gameRoomRef.current!.host_mult + 0.5, 
              display_dmg: dmgBeforeMult, 
              display_dmg_after: dmg, 
              dmg_taker: "guest", 
              host_eval: myEval, 
              guest_eval: oppEval,
              host_health: newHostHealth,
              guest_health: newGuestHealth,
              round_status: "results",
              multi_pv: multiPVRef.current
             })
            .eq("id", currentRoom.id);
        }else if (winner === "opp"){
          await supabase
            .from("hp_game_rooms")
            .update({ 
              guest_mult: gameRoomRef.current!.guest_mult + 0.5,
              display_dmg: dmgBeforeMult, 
              display_dmg_after: dmg, 
              dmg_taker: "host",
              host_eval: myEval, 
              guest_eval: oppEval,
              host_health: newHostHealth,
              guest_health: newGuestHealth,
              round_status: "results",
              multi_pv: multiPVRef.current
            })
            .eq("id", currentRoom.id);
        }else{
          await supabase
            .from("hp_game_rooms")
            .update({ 
              host_mult: gameRoomRef.current!.host_mult + 0.25,
              guest_mult: gameRoomRef.current!.guest_mult + 0.25,
              display_dmg: 0,
              display_dmg_after: 0,
              dmg_taker: "none",
              host_eval: myEval, 
              guest_eval: oppEval,
              host_health: newHostHealth,
              guest_health: newGuestHealth,
              round_status: "results",
              multi_pv: multiPVRef.current
             })
            .eq("id", currentRoom.id);
        }

      }else{
        // guest: wait for evals to appear
        await waitUntil(() => {
          const r = gameRoomRef.current;
          if (!r) return false;
          oppEval = r.host_eval;
          return !!oppEval && oppEval !== 10000;
        });
        await waitUntil(() => {
          const r = gameRoomRef.current;
          if (!r) return false;
          myEval = r.guest_eval;
          return !!myEval && myEval !== 10000;
        });
        console.log("my eval:", myEval, "opponent eval:", oppEval);
        setMyWin(Math.round(1000 * getWinProbability(myEval)) / 10);
        setOppWin(Math.round(1000 * getWinProbability(oppEval)) / 10);
      }

      // Both players wait for health update
      console.log("trying to wait for results " + gameRoomRef.current);
      if (isHost) { // no idea what this does, just seeing if this fixes bug
        await waitUntil(() => gameRoomRef.current!.round_status === "results");
      } else {
        await waitUntil(() => gameRoomRef.current?.round_status === "results");
      }
      console.log("NOW RESULTS");

      /*setShowEffex(winner === "me" ? `✅ +${dmg} damage!` : `❌ -${dmg} HP`);
      stopEffex();*/
      const oppMove = isHost ? gameRoomRef.current!.guest_move : gameRoomRef.current!.host_move
      console.log("multipv is " + gameRoomRef.current!.multi_pv);
      setDisplayEval(gameRoomRef.current!.multi_pv);
      setHPSquares(prev => {
        const newSquareStyles = {
          ...prev
        };
        newSquareStyles[oppMove.substring(0, 2)] = {
          backgroundColor: 'rgba(255,0,0,0.2)'
        };
        newSquareStyles[oppMove.substring(2, 4)] = {
          backgroundColor: 'rgba(255,0,0,0.2)'
        };
        return newSquareStyles;
      });
      const bestMove = gameRoomRef.current!.multi_pv.split(" ")[1];
      console.log("bestmove " + bestMove);
      //console.log("my eval " + myEvalRef.current + " opp " + opponentEvalRef.current);
      if (bestMove === myMoveRef.current || bestMove === oppMove) {
        if (myEval > oppEval) { //my green arrow, opponent's red arrow
          setHPArrows([
            {startSquare: myMoveRef.current.substring(0, 2) as Square,
            endSquare: myMoveRef.current.substring(2, 4) as Square,
            color: 'rgb(0,255,55)',
            },{
              startSquare: oppMove.substring(0, 2) as Square,
            endSquare: oppMove.substring(2, 4) as Square,
            color: 'rgba(255,0,0,0.2)',
            }
          ])
        } else if (myEval < oppEval){ //my red arrow, opponent's green arrow
          setHPArrows(prev => 
            [...prev, {startSquare: oppMove.substring(0, 2) as Square,
            endSquare: oppMove.substring(2, 4) as Square,
            color: 'rgb(0,255,55)',
          }]
        )
        } else { //one or two green arrows
          if (myMoveRef.current == oppMove) {
            setHPArrows([
              {startSquare: myMoveRef.current.substring(0, 2) as Square,
              endSquare: myMoveRef.current.substring(2, 4) as Square,
              color: 'rgb(0,255,55)',
              }
            ])
          } else {
            setHPArrows([
              {startSquare: myMoveRef.current.substring(0, 2) as Square,
              endSquare: myMoveRef.current.substring(2, 4) as Square,
              color: 'rgb(0,255,55)',
              },{
                startSquare: oppMove.substring(0, 2) as Square,
              endSquare: oppMove.substring(2, 4) as Square,
              color: 'rgb(0,255,55)',
              }
            ])
          }
        }
      } else { //green arrow, one or two red arrows
        setHPArrows(prev => 
          [...prev, {startSquare: bestMove.substring(0, 2) as Square,
          endSquare: bestMove.substring(2, 4) as Square,
          color: 'rgb(0,255,55)',
          }]
        )
        if (myMoveRef.current != oppMove) {
          setHPArrows(prev => 
            [...prev, {startSquare: oppMove.substring(0, 2) as Square,
            endSquare: oppMove.substring(2, 4) as Square,
            color: 'rgba(255,0,0,0.2)',
            }]
          )
        }   
      }

      await new Promise(resolve => setTimeout(resolve, 10000)); //wait for new round

      // Check if game over
      const latest = gameRoomRef.current;
      if ((latest?.host_health ?? 1000) <= 0 || (latest?.guest_health ?? 1000) <= 0) {
        if (isHost) {
          await supabase
            .from("hp_game_rooms")
            .update({ status: "finished" })
            .eq("id", currentRoom.id);
        }
        break;
      }
    }

    gameLoopRef.current = false;
  }
      
  useEffect(() => {
    console.log(screen)
  }, [screen]);

  const [roomStatus, setRoomStatus] = useState<string>("waiting");

  // Start game loop and presence when room becomes active
  useEffect(() => {
    if (roomStatus !== "active" || (!HPGameRoom && !ClassicGameRoom)) return;
    if (ClassicGameRoom) {
      setupPresence(ClassicGameRoom.id);
      startClassicGameLoop();
    } else if (HPGameRoom) {
      setupPresence(HPGameRoom.id);
      startGameLoop();
    }

    return () => {
      stopMyClock();
      gameLoopRef.current = false;
      if (presenceChannelRef.current) {
        supabase.removeChannel(presenceChannelRef.current);
      }
    };
  }, [roomStatus]);

  async function joinRoom(code: string, mode: VersusMode) {
    if (!user) return;
    const config = VERSUS_CONFIG[mode];

    // Only claim the room if it's still waiting and has no guest
    const { data: claimed, error: updateError } = await supabase
      .from(config.table)
      .update({ guest_id: user.id, guest_username: myName, status: "active" })
      .eq("code", code.toUpperCase())
      .eq("status", "waiting")
      .is("guest_id", null)
      .select();

    if (updateError) {
      console.error("update error:", updateError);
      setMultiplayerError("Failed to join room.");
      return;
    }

    if (!claimed || claimed.length === 0) {
      setMultiplayerError("Room not found or already started.");
      return;
    }

    config.setRoom(claimed[0]);
    setIsHost(false);
    setScreen(config.joinScreen);
    subscribeToRoom(claimed[0].id, mode);
  }

  const roomChannelRef = useRef<any>(null);

  function subscribeToRoom(roomId: string, mode: VersusMode) {
    const config = VERSUS_CONFIG[mode];

    if (roomChannelRef.current) {
      supabase.removeChannel(roomChannelRef.current);
    }

    const channel = supabase
      .channel(`room:${roomId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: config.table,
          filter: `id=eq.${roomId}`,
        },
        (payload) => {
          console.log("Room updated:", payload.new);
          const updated = payload.new as any;

          (config.setRoom as (r: any) => void)(updated);
          setRoomStatus(updated.status);

          if (updated.status === "active") {
            setScreen(config.activeScreen);
          } else {
            console.log("INACTIVE: " + updated.status);
          }

          config.onUpdate(updated);
        }
      )
      .subscribe((status) => {
        console.log("Subscription status:", status);
      });

    roomChannelRef.current = channel;
  }

  // Clean up on unmount
  useEffect(() => {
    return () => {
      if (roomChannelRef.current) {
        supabase.removeChannel(roomChannelRef.current);
      }
    };
  }, []);

  async function findOrCreateRoom(mode: VersusMode) {
    if (!user) return;
    const config = VERSUS_CONFIG[mode];

    const { data: rooms, error } = await supabase
      .from(config.table)
      .select()
      .eq("status", "waiting")
      .neq("host_id", user.id)
      .order("created_at", { ascending: true })
      .limit(1);

    console.log("found rooms:", rooms, "error:", error);

    if (rooms && rooms.length > 0) {
      await joinRoom(rooms[0].code, mode);
    } else {
      await createRoom(mode);
    }
  }

  async function levelUp() {
    if (!user) return;
    const newLevel = userProgress.level + 1;
    const newUnlocks = levelUnlocks[newLevel] ?? []; // openings unlocked at this level
    const updated = [...userProgress.openings_level_1, ...newUnlocks];

    const { error } = await supabase
      .from("user_progress")
      .update({ level: newLevel, openings_level_1: updated})
      .eq("user_id", user.id);

    if (!error) {
      setUserProgress({ level: newLevel, small_level: userProgress.small_level, tier: userProgress.tier, openings_level_1: updated, openings_level_2: userProgress.openings_level_2, openings_level_3: userProgress.openings_level_3, openings_level_4: userProgress.openings_level_4, unlocked_achievements: userProgress.unlocked_achievements, stakes: userProgress.stakes});
      if (newUnlocks.length > 0) {
        //setGameResult(prev => `${prev}\nLevel ${newLevel}! Unlocked: ${newUnlocks.join(", ")}`);
        setGameResult(prev => 
          `${prev}\n Level <span style="color: #3cff00;">${newLevel}</span>! Unlocked: ${newUnlocks.join(", ")}`
        );
      } else {}
    }
  }

  /*async function addMoveToLine(opening: string, lineKey: string, move: string) {
    if (!user) return;
    const line = openingLines[opening]?.find(l => l.line_key === lineKey);
    if (!line) return;
    const updatedMoves = line.moves + " " + move;
    const { error } = await supabase
      .from("opening_lines")
      .update({ moves: updatedMoves })
      .eq("user_id", user.id)
      .eq("opening", opening)
      .eq("line_key", lineKey);

    if (error) {
      console.error("Failed to update line:", error);
      return;
    }
    setOpeningLines(prev => ({
      ...prev,
      [opening]: prev[opening].map(l => l.line_key === lineKey ? { ...l, moves: updatedMoves } : l),
    }));
  }*/

  async function getMoveInfos(fen: string, opening: string): Promise<MoveInfo[]> {
    const game = new Chess(fen);
    const lines = await workerA.getTop6Lines(fen, 16);

    return lines.map(line => {
      const moveSan = line.pv.split(" ")[0];
      const move = game.move(moveSan);
      let isMain = false;
      const lines = openingLines[opening] ?? [];
      const mainLine = lines.find(l => l.line_key === "main_line")?.moves ?? null;
      if (mainLine && mainLine.includes(moveSan)) {
        isMain = true;
      }
      game.undo();
      return {
        san: move.san,
        from: move.from,
        to: move.to,
        piece: move.piece,
        eval: line.cp / 100,
        main: isMain,//true if in main line on table
      };
    });
  }

  function getPlyLength(line: string): number {
    return line
      .replace(/\d+\.\s*/g, "")
      .trim()
      .split(/\s+/)
      .filter(Boolean).length;
  }

  function getOpeningLines(opening: string): { key: string; label: string; line: string; plyLength: number }[] {
    const lines = openingLines[opening] ?? [];
    return lines.map(l => ({
      key: l.line_key,
      label: l.line_key.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase()),
      line: l.moves,
      plyLength: getPlyLength(l.moves),
    }));
  }

  async function updateChallengeLine(opening: string, sourceLineKey: string, newMoveSan: string){
    if (!user) {
      console.log("error: user not logged in");
      return;
    }
    const sourceLine = openingLines[opening]?.find(l => l.line_key === sourceLineKey);
    if (!sourceLine) {
      console.log("error: source line not found");
      return;
    }
    let newMoves = "";
    if(sourceLine.moves.split(" ").length % 3 === 0){
      newMoves = sourceLine.moves + " " + (sourceLine.moves.split(" ").length / 3 + 1) + ". " + newMoveSan;
    }else{
      newMoves = sourceLine.moves + " " + newMoveSan;
    }
    let newLineKey = `${sourceLineKey}_${newMoveSan}`;
    //check if newLineKey already exists in openingLines[opening]
    if (openingLines[opening]?.some(l => l.line_key === newLineKey)) {
      console.log("changing sourceLineKey: " + newLineKey)
      let linekeyparts = newLineKey.split("_");
      linekeyparts[0].replace("e", "e1");
      newLineKey = linekeyparts.join("_");
      console.log("changed line key: " + newLineKey);
    }
    const { error } = await supabase
    .from("opening_lines")
    .update({
      line_key: newLineKey,
      moves: newMoves,
    })
    .eq("user_id", user.id)
    .eq("opening", opening)
    .eq("line_key", sourceLineKey); 

    if (error) {
      console.error("Failed to edit line:", error);
      return;
    }
    setOpeningLines(prev => ({
      ...prev,
      [opening]: prev[opening].map(l =>
        l.line_key === sourceLineKey
          ? { ...l, line_key: newLineKey, moves: newMoves }
          : l
      ),
    }));
  }

  async function createNewLineFromChallenge(opening: string, sourceLineKey: string, newzMove: string, fen: string): Promise<string> {
    if (!user) {
      console.error("User not logged in");
      return "";
    }
    const sourceLine = openingLines[opening]?.find(l => l.line_key === sourceLineKey);
    if (!sourceLine) {
      console.error("Source line not found");
      return "";
    }
    const newMove = uciToSan(newzMove, fen);
    let newMoves = "";
    if(sourceLine.moves.split(" ").length % 3 === 0){
      newMoves = sourceLine.moves + " " + (sourceLine.moves.split(" ").length / 3 + 1) + ". " + newMove;
    }else{
      newMoves = sourceLine.moves + " " + newMove;
    }
    let newLineKey = "";
    if(sourceLineKey.startsWith("challenge")){
      newLineKey = `${sourceLineKey}_${newMove}`;
    }else{
      newLineKey = `challenge_${sourceLineKey}_${newMove}`;
    }

    const { error } = await supabase.from("opening_lines").insert({
      user_id: user.id,
      opening,
      line_key: newLineKey,
      moves: newMoves,
      source_line_key: sourceLineKey,
    });

    if (error) {
      console.error("Failed to save new line:", error);
      return "";
    }

    setOpeningLines(prev => ({
      ...prev,
      [opening]: [...(prev[opening] ?? []), { line_key: newLineKey, moves: newMoves, source_line_key: sourceLineKey }],
    }));
    return newLineKey;
  }

  function highlightKingSquare(chessInstance: Chess, type: string) {
    let cSquare = "a1";
    while(chessInstance.get(cSquare as Square) === null || chessInstance.get(cSquare as Square)?.type !== 'k' || chessInstance.get(cSquare as Square)?.color !== chessInstance.turn()){
      if(cSquare[1] !== '8'){
        cSquare = cSquare[0] + String.fromCharCode(cSquare.charCodeAt(1) + 1);
      }else{
        cSquare = String.fromCharCode(cSquare.charCodeAt(0) + 1) + '1';
      }
    };
    if(screen === "daily" || type === "daily"){
      setDailySquares({
        [cSquare]: {
          backgroundColor: 'rgba(255,0,0,0.2)'
        }
      });
    }else if(type === "small"){
      setSmallSquares({
        [cSquare]: {
          backgroundColor: 'rgba(255,0,0,0.2)'
        }
      }); 
    }else if(type === "big"){
      setOptionSquares({
        [cSquare]: {
          backgroundColor: 'rgba(255,0,0,0.2)'
        }
      });
    }
  }

  //const [squareStyles, setSquareStyles] = useState<Record<string, React.CSSProperties>>({});
  const [optionSquares, setOptionSquares] = useState<Record<string, React.CSSProperties>>({});
  const [dailySquares, setDailySquares] = useState<Record<string, React.CSSProperties>>({});
  const [smallSquares, setSmallSquares] = useState<Record<string, React.CSSProperties>>({});
  const [beginSquares, setBeginSquares] = useState<Record<string, React.CSSProperties>>({});
  const [arrows, setArrows] = useState<Arrow[]>([]);
  const [arrows2, setArrows2] = useState<Arrow[]>([]);
  const [beginArrows, setBeginArrows] = useState<Arrow[]>([]);
  const [oldEval, setOldEval] = useState(-10000);
  const isAnalyzing = useRef(false);
  const [moveInfos, setMoveInfos] = useState<MoveInfo[]>([]);

  const [HPArrows, setHPArrows] = useState<Arrow[]>([]); // HP is versus HP
  const [HPSquares, setHPSquares] = useState<Record<string, React.CSSProperties>>({});

  const [VCArrows, setVCArrows] = useState<Arrow[]>([]); // VC is versus classic
  const [VCSquares, setVCSquares] = useState<Record<string, React.CSSProperties>>({});

  useEffect(() => {
    //console.log("UPDATE");
    // Prevent re-entrant calls
    if (isAnalyzing.current) return;
    //console.log("UPDATE2");

    const smallGame = smallGameRef.current;
    if (!smallGame) return;
    setSmallSquares({});
    setArrows([]);

    if (isAnalysisMove === "real") {
      setPosHistory([chessPosition]);
      setMovesPlayed(prev => {
        const next = prev + 1;
        return next;
      });
      setGameStatus("Moves played: " + (movesplayed + 1));
    } else {
      setPosHistory(prev => [...prev, chessPosition]);
    }

    smallGame.load(chessPosition);

    if (isAnalysisMove !== "endAnalysis") {
      isAnalyzing.current = true;
      findBestMove(isAnalysisMove, chessPosition).finally(() => {
        isAnalyzing.current = false;
      });
    } else {
      highlightKingSquare(smallGame, "small");
    }
  }, [chessPosition]);

  useEffect(() => {
    console.log("BIGUPDATE");
    setNonePV("");
    setStockEval(undefined);
    const startIt = async () => {
      console.log("NONEPV STARTING");
      try {
        console.log("NONEPV 1 " + bigChessPosition);
        const depth = isChallenge === "" ? 18 : 20;
        const bestLine = await workerA.getBestLine(bigChessPosition, depth);
        setNonePV(bestLine?.pv);
        console.log("NONEPV 2 " + bigChessPosition);
        const stockGame = new Chess(bigChessPosition);
        try{
          const stockMove = bestLine?.pv.split(" ")?.[0];
          console.log("NONEPV 3 " + bestLine?.pv);
          stockGame.move({ from: stockMove.charAt(0) + stockMove.charAt(1), to: stockMove.charAt(2) + stockMove.charAt(3) });
          console.log("NONEPV 4 " + stockMove);
        }catch (error){
          console.log("EVALERROR" + error);
        }
        const stockfishEval = await workerB.getEval(stockGame.fen(), 20);
        console.log("NONEPV " + bestLine?.pv);
        if (movesplayed <= 0){
          setStartingEval(-1 * stockfishEval);
          setEvalHistory(prev => [...prev, -1 * stockfishEval]);
          console.log("Starting Eval logged: " + oldFen);
          setOldEval(-1 * stockfishEval);
        }
        setStockEval(stockfishEval);
      } catch (error) {
        console.log("EVALERROR");
      }
    }
    if(started > -1 && reqMove === "none") {
      console.log("STARTING");
      startIt().then(() => {console.log("EVALDONE")}
    )}else{
      console.log(started + " | " + reqMove);
    }
  }, [bigChessPosition])

  useEffect(() => {
    if(isHost && HPGameRoom?.current_fen !== "rnbkqbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBKQBNR w - - 0 1" && HPGameRoom?.current_fen !== null && HPGameRoom?.current_fen !== ""){
      console.log("POS CHANGE HOST " + HPGameRoom?.current_fen);
      setMultiPV("");
      const startIt = async () => {
        try {
          console.log("LOOKING FOR LINES " + HPGameRoom?.current_fen);
          const lines = await workerA.getMultiPV((HPGameRoom?.current_fen || ""), 20, 3);
          console.log("GOT LINES");
          const maxMoves = 6;
          const formatted = lines
            .filter(line => line)
            .map(line => {
              const shortPv = line.pv
                .split(" ")
                .slice(0, maxMoves)
                .join(" ");

              if (line.mate !== null) {
                return `#${line.mate} ${shortPv}`;
              }
              
              if (line.cp !== null) {
                if (HPGameRoom?.current_fen.split(" ")[1] === "b" && line.cp !== null) {
                  line.cp = -line.cp;
                }
                return `${line.cp > 0 ? "+" : ""}${(line.cp / 100).toFixed(2)} ${shortPv}`;
              }

              return null;
            })
            .filter(Boolean)
            .join("\n");

          //const stockMove = lines[0]?.pv?.split(" ")?.[0];
          setMultiPV(formatted);
          await supabase
            .from("hp_game_rooms")
            .update({ multi_pv: formatted })
            .eq("id", gameRoomRef.current!.id)
          console.log(formatted);
        } catch (error) {
          console.log("EVALERROR");
        }
      }
      if(started > 0 && reqMove === "none") {
        console.log("STARTING" + started);
        startIt().then(() => {console.log("EVALDONE")}
      )}else{
        console.log(started + " | " + reqMove);
      }
    }
  }, [HPGameRoom?.current_fen])

  useEffect(() => {
    beginPositionRef.current = beginPosition;
    console.log("BEGINUPDATE");
    setNonePV("");
    setStockEval(undefined);
    const startIt = async () => {
      console.log("NONEPV STARTING");
      try {
        console.log("NONEPV 1 " + beginPosition);
        const depth = 18;
        const bestLine = await workerA.getBestLine(beginPosition, depth);
        setNonePV(bestLine?.pv);
        console.log("NONEPV 2 " + beginPosition);
        const stockGame = new Chess(beginPosition);
        try{
          const stockMove = bestLine?.pv.split(" ")?.[0];
          console.log("NONEPV 3 " + bestLine?.pv);
          stockGame.move({ from: stockMove.charAt(0) + stockMove.charAt(1), to: stockMove.charAt(2) + stockMove.charAt(3) });
          console.log("NONEPV 4 " + stockMove);
        }catch (error){
          console.log("EVALERROR" + error);
        }
        const stockfishEval = await workerB.getEval(stockGame.fen(), 20);
        console.log("NONEPV " + bestLine?.pv);
        setStockEval(stockfishEval);
      } catch (error) {
        console.log("EVALERROR");
      }
    }
    if(phase > 0){
      console.log("STARTING");
      startIt().then(() => {console.log("EVALDONE")})
    }
  }, [beginPosition])

  function handleJumpToMove(index: number) {
    const smallGame = smallGameRef.current;
    if (!smallGame) return;
    const fen = bPosHistory[index];
    if (!fen) return;
    
    setisAnalysisMove("endAnalysis");
    setArrows([]);
    setShowBack2(true);
    setStoreGameResult(gameResult);
    setGameResult("");
    smallGame.load(fen);
    setChessPosition(fen);
    setPosHistory(prev => prev.slice(0, index + 1));
  }

  function dailyHandleJumpToMove(index: number) {
    const chessGame = chessGameRef.current;
    if (!chessGame) return;
    const fen = dailyFens[index];
    if (!fen) return;
    
    setisAnalysisMove("endAnalysis");
    setArrows([]);
    setDailySquares({});
    setShowBack2(true);
    setStoreGameResult(gameResult);
    setGameResult("");
    chessGame.load(fen);
    setBigChessPosition(fen);
    setPosHistory([fen]);
    console.log("PosHistory: " + posHistory);
  }

  async function triggerEnd(finalmessage: string, accuracy: number, result: string, opening: string){
    if(result === "Win" && opening === "English" && !userProgress.unlocked_achievements?.includes("C4!!!")){
      setShowPopup("Achievement unlocked! " + "C4!!!");
      stopPopup();
      const { data, error } = await supabase
        .rpc('unlock_achievement', { 
          p_user_id: user!.id, 
          p_achievement_name: "C4!!!"
        });
      if(error){
        console.log(data + " " + error);
      }
    }else if(result === "Win" && rossolimo && opening === "Sicilian" && !userProgress.unlocked_achievements?.includes("Chess speaks for itself")){
      setShowPopup("Achievement unlocked! " + "Chess speaks for itself");
      stopPopup();
      const { data, error } = await supabase
        .rpc('unlock_achievement', { 
          p_user_id: user!.id, 
          p_achievement_name: "Chess speaks for itself"
        });
      if(error){
        console.log(data + " " + error.message + " " + error.hint);
      }
    }

    if (result === "Win") {
      if (userProgress.openings_level_1?.includes(opening)){
        const updatedOpenings = (userProgress.openings_level_1 ?? []).filter(o => o !== opening);
        await supabase
          .from("user_progress")
          .update({ openings_level_1: updatedOpenings })
          .eq("user_id", user!.id);
        await supabase
          .from("user_progress")
          .update({ openings_level_2: [...userProgress.openings_level_2, opening] })
          .eq("user_id", user!.id);
        if (userProgress.openings_level_2.length === 0){
          setUserProgress(prev => ({
            ...prev,
            openings_level_1: updatedOpenings,
            openings_level_2: [...prev.openings_level_2, opening, "Random"],
          }));
          await supabase
            .from("user_progress")
            .update({ small_level: userProgress.small_level + 2 })
            .eq("user_id", user!.id);
        }else{
          setUserProgress(prev => ({
            ...prev,
            openings_level_1: updatedOpenings,
            openings_level_2: [...prev.openings_level_2, opening],
          }));
          await supabase
            .from("user_progress")
            .update({ small_level: userProgress.small_level + 1 })
            .eq("user_id", user!.id);
        }
        //if (userProgress.openings_level_2.length === 0 || userProgress.openings_level_2.length === 2 || userProgress.openings_level_2.length === 4 || userProgress.openings_level_2.length === 6 || userProgress.openings_level_2.length === 7 || userProgress.openings_level_2.length === 17){
        if(userProgress.small_level === 3 || userProgress.small_level === 4 || userProgress.small_level === 6 || userProgress.small_level === 8 || userProgress.small_level === 9 || userProgress.small_level === 19){
          levelUp();
          console.log("Level up!" + opening + " " + userProgress.small_level);
          if(tierChange[userProgress.small_level] !== null){
            setUserProgress(prev => ({
              ...prev,
              tier: tierChange[userProgress.small_level],
            }));
            await supabase
              .from("user_progress")
              .update({ tier: tierChange[userProgress.small_level] })
              .eq("user_id", user!.id);
          }
        }
      }else if (userProgress.openings_level_2?.includes(opening)){
        if(userProgress.level >= 6){
          const updatedOpenings = (userProgress.openings_level_2 ?? []).filter(o => o !== opening);
          await supabase
            .from("user_progress")
            .update({ openings_level_2: updatedOpenings })
            .eq("user_id", user!.id);
          const updatedNextOpenings = (userProgress.openings_level_3 ? [...userProgress.openings_level_3, opening] : [opening]);
          await supabase
            .from("user_progress")
            .update({ openings_level_3: updatedNextOpenings })
            .eq("user_id", user!.id);
          setUserProgress(prev => ({
            ...prev,
            openings_level_2: updatedOpenings,
            openings_level_3: updatedNextOpenings,
          }));
          await supabase
            .from("user_progress")
            .update({ small_level: userProgress.small_level + 1 })
            .eq("user_id", user!.id);
          if(userProgress.small_level === 3 || userProgress.small_level === 4 || userProgress.small_level === 6 || userProgress.small_level === 8 || userProgress.small_level === 9 || userProgress.small_level === 19){
            levelUp();
            console.log("Level up!" + opening + " " + userProgress.small_level);
            if(tierChange[userProgress.small_level] !== null){
              setUserProgress(prev => ({
                ...prev,
                tier: tierChange[userProgress.small_level],
              }));
              await supabase
                .from("user_progress")
                .update({ tier: tierChange[userProgress.small_level] })
                .eq("user_id", user!.id);
            }
          }
        }
      }else if (userProgress.openings_level_3?.includes(opening)){
        if(userProgress.level >= 7){
          const updatedOpenings = (userProgress.openings_level_3 ?? []).filter(o => o !== opening);
          await supabase
            .from("user_progress")
            .update({ openings_level_3: updatedOpenings })
            .eq("user_id", user!.id);
          const updatedNextOpenings = (userProgress.openings_level_4 ? [...userProgress.openings_level_4, opening] : [opening]);
          await supabase
            .from("user_progress")
            .update({ openings_level_4: updatedNextOpenings })
            .eq("user_id", user!.id);
          setUserProgress(prev => ({
            ...prev,
            openings_level_3: updatedOpenings,
            openings_level_4: updatedNextOpenings,
          }));
          await supabase
            .from("user_progress")
            .update({ small_level: userProgress.small_level + 1 })
            .eq("user_id", user!.id);
          if(userProgress.small_level === 3 || userProgress.small_level === 4 || userProgress.small_level === 6 || userProgress.small_level === 8 || userProgress.small_level === 9 || userProgress.small_level === 19){
            levelUp();
            console.log("Level up!" + opening + " " + userProgress.small_level);
            if(tierChange[userProgress.small_level] !== null){
              setUserProgress(prev => ({
                ...prev,
                tier: tierChange[userProgress.small_level],
              }));
              await supabase
                .from("user_progress")
                .update({ tier: tierChange[userProgress.small_level] })
                .eq("user_id", user!.id);
            }
          }
        }
      }else if (stake !== 0){
        const stakeCount = (userProgress.stakes ?? []).filter(o => o === opening).length;
        if (stake > stakeCount) {//stake completion
          console.log("STAKE WIN " + stake + " " + stakeCount);
          const updatedStakes: string[] = [...(userProgress.stakes || []), opening];
          setUserProgress(prev => ({
            ...prev,
            stakes: updatedStakes
          }));
          await supabase
            .from("user_progress")
            .update({ stakes: updatedStakes })
            .eq("user_id", user!.id);
        }else{
          console.log("STAKE FAIL " + stake + " " + stakeCount);
        }
      }
    }
    setGameResult(finalmessage);
    await saveGameResult(accuracy, result, opening);
  }

  //async function dailyTriggerEnd(finalmessage: string, accuracy: number, daily_score: number){
  async function dailyTriggerEnd(finalmessage: string){
    setGameResult(finalmessage);
    //await saveDailyGameResult(accuracy, daily_score);
  }

  async function saveGameResult(accuracy: number, result: string, opening: string) {
    if (!user) return; // not logged in, skip
    const { error } = await supabase
      .from("classic_game_results")
      .insert({ user_id: user.id, accuracy, result, opening });
    if (error) console.error("Failed to save game result:", error);
  }

  /*async function saveDailyGameResult(accuracy: number, daily_score: number) {
    if (!user) return; // not logged in, skip
    const daily_id = new Date().toISOString().split("T")[0];
    const { error } = await supabase
      .from("daily_game_results")
      .insert({ user_id: user.id, accuracy, daily_score, daily_id });
    if (error) console.error("Failed to save daily game result:", error);
  }*/

  async function blankAnalysis(chessPos: string): Promise<void> {
    const lines = await workerB.getMultiPV(chessPos, 18, 3);
    const maxMoves = 6;
    const formatted = lines
      .filter(line => line)
      .map(line => {
        const shortPv = line.pv
          .split(" ")
          .slice(0, maxMoves)
          .join(" ");

        if (line.mate !== null) {
          return `#${line.mate} ${shortPv}`;
        }
        
        if (line.cp !== null) {
          if (chessPos.split(" ")[1] === "b" && line.cp !== null) {
            line.cp = -line.cp;
          }
          return `${line.cp > 0 ? "+" : ""}${(line.cp / 100).toFixed(2)} ${shortPv}`;
        }

        return null;
      })
      .filter(Boolean)
      .join("\n");

    setDisplayEval(formatted);
    const bestMove = lines[0]?.pv?.split(" ")?.[0];
    const secondMove = lines[1]?.pv?.split(" ")?.[0];
    const thirdMove = lines[2]?.pv?.split(" ")?.[0];
    setArrows(
      bestMove
        ? [
            {
              startSquare: bestMove.substring(0, 2) as Square,
              endSquare: bestMove.substring(2, 4) as Square,
              color: "rgb(0, 128, 0)",
            },
            ...(secondMove ? [{
                startSquare: secondMove.substring(0, 2) as Square,
                endSquare: secondMove.substring(2, 4) as Square,
                color: "rgb(40, 128, 40)",
              }]
            : []),
            ...(thirdMove ? [{
                startSquare: thirdMove.substring(0, 2) as Square,
                endSquare: thirdMove.substring(2, 4) as Square,
                color: "rgb(40, 148, 40)",
              }]
            : []),
        ]
      : []
    );
    //setPosHistory(prev => [...prev, chessPos]);
  }

  async function findBestMove(moveType: string, chessPos: string, beforeFen: string = ""): Promise<void> {
    const chessGame = chessGameRef.current;
    if (!chessGame) return;
    let fenAfterMove = "";
    let fenBeforeMove = "";
    if (moveType === "real"){
      fenAfterMove = chessGame.fen();
      //chessGame.ascii
      fenBeforeMove = oldFen;
    }else{
      fenAfterMove = chessPos;
      if (screen === "daily"){
        fenBeforeMove = beforeFen;
      }else{
        fenBeforeMove = posHistory[posHistory.length - 1];
      }
    }
    if (movesplayed > -3){
      try {
        console.log("findBestMove started", { moveType, fenAfterMove, fenBeforeMove });
        if (moveType !== "analysis"){
        while (nonePVRef.current === "" && !(showBack2 === true)){
          console.log("waiting for nonePV" + nonePV);
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      }
        console.log("done waiting " + nonePV + " | " + nonePVRef.current);
        let result = nonePVRef.current;
        if(oldMove !== nonePVRef.current.split(" ")[0]) {
          result = (await workerD.getBestLine(chessPosition, 18)).pv;
        }else{
          console.log("skipping findBestMove evaluation");
        }
        const pv = result;
        console.log("PV: " + pv);
        const bestMove = pv?.split(" ")?.[0];
        const bestResponse = pv?.split(" ")?.[1];
        const nextResponse = pv?.split(" ")?.[2];

        /*const [result, result2] = await Promise.all([
          workerA.getBestLine(fenAfterMove, 18).then(r => { console.log("workerA done", r); return r; }),
          workerB.getBestLine(fenBeforeMove, 18).then(r => { console.log("workerB done", r); return r; }),
        ]);*/
        
        if (showBack2 === true && moveType === "analysis"){
          const lines = await workerB.getMultiPV(fenAfterMove, 18, 3);
          const maxMoves = 6;
          const formatted = lines
            .filter(line => line)
            .map(line => {
              const shortPv = line.pv
                .split(" ")
                .slice(0, maxMoves)
                .join(" ");

              if (line.mate !== null) {
                return `#${line.mate} ${shortPv}`;
              }
              
              if (line.cp !== null) {
                if (fenAfterMove.split(" ")[1] === "b" && line.cp !== null) {
                  line.cp = -line.cp;
                }
                return `${line.cp > 0 ? "+" : ""}${(line.cp / 100).toFixed(2)} ${shortPv}`;
              }

              return null;
            })
            .filter(Boolean)
            .join("\n");

          setDisplayEval(formatted);
        };

        let pv2 = nonePVRef.current;
        if(moveType === "analysis"){
          pv2 = (await workerA.getBestLine(fenBeforeMove, 18)).pv;
        }
        const bestMove2 = pv2?.split(" ")?.[0];
        
        if (oldMove === bestMove2){
          setArrows(
          nextResponse
            ? [
                {
                  startSquare: nextResponse.substring(0, 2) as Square,
                  endSquare: nextResponse.substring(2, 4) as Square,
                  color: "rgb(0, 128, 0)",
                },
                ...(bestResponse
                  ? [{
                      startSquare: bestResponse.substring(0, 2) as Square,
                      endSquare: bestResponse.substring(2, 4) as Square,
                      color: "rgb(0, 128, 0)",
                    }]
                  : []),
              ]
            : []
          );
          if (screen === "daily"){
            setDailySquares(prev => {
              const newSquareStyles = {
                ...prev
              };
              newSquareStyles[oldMove.substring(0, 2)] = {
                backgroundColor: "rgba(0, 128, 0, 0.2)"
              };
              newSquareStyles[oldMove.substring(2, 4)] = {
                backgroundColor: "rgba(0, 128, 0, 0.2)"
              };
              return newSquareStyles;
            });
          }else{
            setSmallSquares(prev => {
              const newSquareStyles = {
                ...prev
              };
              newSquareStyles[oldMove.substring(0, 2)] = {
                backgroundColor: "rgba(0, 128, 0, 0.2)"
              };
              newSquareStyles[oldMove.substring(2, 4)] = {
                backgroundColor: "rgba(0, 128, 0, 0.2)"
              };
              return newSquareStyles;
            });
          }
        }else{
          console.log("not best move: " + oldMove + " " + bestMove2);
          if(oldMove !== '' && bestMove2 !== ''){
            setArrows(
            bestMove
              ? [
                  {
                    startSquare: bestMove.substring(0, 2) as Square,
                    endSquare: bestMove.substring(2, 4) as Square,
                    color: "rgb(255, 0, 0)", // red = best move
                  },
                  ...(bestResponse
                    ? [{
                        startSquare: bestResponse.substring(0, 2) as Square,
                        endSquare: bestResponse.substring(2, 4) as Square,
                        color: "rgb(255, 0, 0)", // red = best response
                      }]
                    : []),
                  ...(nextResponse
                    ? [{
                        startSquare: nextResponse.substring(0, 2) as Square,
                        endSquare: nextResponse.substring(2, 4) as Square,
                        color: "rgb(129, 0, 0)", // red = best response
                      }]
                    : []),
                  ...(bestMove2 && bestMove2 !== bestResponse
                    ? [{
                        startSquare: bestMove2.substring(0, 2) as Square,
                        endSquare: bestMove2.substring(2, 4) as Square,
                        color: "rgb(0, 128, 0)", // green = best response
                      }]
                    : []),
                ]
              : []
            );
          };
          if (movesplayed > -1) {
            if (screen === "daily"){
              setDailySquares(prev => {
                const newSquareStyles = {
                  ...prev
                };
                newSquareStyles[bestMove2.substring(0, 2)] = {
                  backgroundColor: "rgba(0, 128, 0, 0.2)"
                };
                newSquareStyles[bestMove2.substring(2, 4)] = {
                  backgroundColor: "rgba(0, 128, 0, 0.2)"
                };
                newSquareStyles[oldMove.substring(0, 2)] = {
                  backgroundColor: 'rgba(255, 0, 0, 0.2)'
                };
                newSquareStyles[oldMove.substring(2, 4)] = {
                  backgroundColor: 'rgba(255, 0, 0, 0.2)'
                };
                return newSquareStyles;
              });
            }else{
              setSmallSquares(prev => {
                const newSquareStyles = {
                  ...prev
                };
                newSquareStyles[bestMove2.substring(0, 2)] = {
                  backgroundColor: "rgba(0, 128, 0, 0.2)"
                };
                newSquareStyles[bestMove2.substring(2, 4)] = {
                  backgroundColor: "rgba(0, 128, 0, 0.2)"
                };
                newSquareStyles[oldMove.substring(0, 2)] = {
                  backgroundColor: 'rgba(255, 0, 0, 0.2)'
                };
                newSquareStyles[oldMove.substring(2, 4)] = {
                  backgroundColor: 'rgba(255, 0, 0, 0.2)'
                };
                return newSquareStyles;
              });
            }
          }
        }
      } catch (err) {
        console.error(err);
      }
    }
  }

  async function handleBack() {
    const smallGame = smallGameRef.current;
    if (!smallGame) return;
    setisAnalysisMove("endAnalysis");
    if(posHistory.length > 1){
      smallGame.load(posHistory[posHistory.length - 2]);
      setPosHistory(prev => prev.slice(0, -1));
    }else{
      smallGame.load(oldFen);
    }
    blankAnalysis(smallGame.fen());
    setChessPosition(smallGame.fen());
  }

  async function dailyHandleBack() {
    const chessGame = chessGameRef.current;
    if (!chessGame) {
      console.log("chessGame not found");
      return;
    }
    setisAnalysisMove("endAnalysis");
    chessGame.load(posHistory[posHistory.length - 2]);
    setPosHistory(prev => prev.slice(0, -1));
    console.log("PosHistory: " + posHistory);
    //chessGame.load(oldFen);
    setDailySquares({});
    setArrows([]);
    blankAnalysis(chessGame.fen());
    setBigChessPosition(chessGame.fen());
  }

  async function stopEffex(damessage: string = "") {
    await new Promise(resolve => setTimeout(resolve, 1500));
    if(damessage !== ""){
      await new Promise(resolve => setTimeout(resolve, 1500));
      setShowEffex(damessage);
      await new Promise(resolve => setTimeout(resolve, 1500));
    }
    setShowEffex("");
  }

  async function stopPopup() {
    await new Promise(resolve => setTimeout(resolve, 5000));
    /*if(damessage !== ""){
      await new Promise(resolve => setTimeout(resolve, 1500));
      setShowPopup(damessage);
      await new Promise(resolve => setTimeout(resolve, 1500));
    }*/
    setShowPopup("");
  }

  const PIECE_VALUES: Record<string, number> = {
    p: 1, n: 3, b: 3, r: 5, q: 9, k: 99
  };

  const PIECE2_VALUES: Record<string, number> = {
    p: 1, n: 3.2, b: 3.3, r: 5.1, q: 8.8, k: 0
  };

  function countAttackedPieces(fen: string): number[] {
    const fenParts = fen.split(" ");
    const sideToMove = fenParts[1] as "w" | "b";
    const opponent = sideToMove === "w" ? "b" : "w";

    const stmFen = [...fenParts]; stmFen[1] = sideToMove;
    const oppFen = [...fenParts]; oppFen[1] = opponent;

    if (fenParts[3] !== "-") {
      const epSquare = fenParts[3];
      
      if (sideToMove === "w" && !epSquare.endsWith("6")) {
          stmFen[3] = "-";
      }
      if (sideToMove === "b" && !epSquare.endsWith("3")) {
          stmFen[3] = "-";
      }

      if (opponent === "w" && !epSquare.endsWith("6")) {
          oppFen[3] = "-";
      }
      if (opponent === "b" && !epSquare.endsWith("3")) {
          oppFen[3] = "-";
      }
    }
    const stmGame = new Chess(stmFen.join(" "));
    const oppGame = new Chess(oppFen.join(" "));

    // Use moves() only for finding attackers (captures),
    // but use isAttacked() for checking if a square is defended
    function getAttackers(game: Chess, square: string): { from: string, piece: string }[] {
      return game.moves({ verbose: true })
        .filter(m => m.to === square)
        .map(m => ({ from: m.from, piece: m.piece }));
    }

    const board = stmGame.board();
    let attackedCount = 0;

    let multiplier = 1;
    let stmMaterial = 0;
    let oppMaterial = 0;
    let pieces: string[] = [];
    let side = "s";

    for (let rank = 0; rank < 8; rank++) {
      for (let file = 0; file < 8; file++) {
        const piece = board[rank][file];
        const square = (String.fromCharCode(97 + file) + (8 - rank)) as Square;

        //multiplier code
        if(square === "a1" || square === "h1" || square === "a8" || square === "h8"){
          if(piece?.type !== "r"){
            multiplier *= 1.05;
            console.log("rook not on edge: " + square + " multiplier: " + multiplier);
          }
        }
        if (!piece) continue;
        if(piece.color === sideToMove){
          side = "s";
        }else{
          side = "o";
        }
        pieces.push((piece.type + square[0] + side));
        /*if(piece.type === "r"){
          if(square === "a1" || square === "h1" || square === "a8" || square === "h8"){
            multiplier *= 0.95;
            console.log("rook on edge: " + square + " multiplier: " + multiplier);
          }*/
        if (piece.type === "n"){
          if((square[0] === "b" || square[0] === "g" || square[0] === "a" || square[0] === "h" || square[1] === "2" || square[1] === "7" || square[1] === "1" || square[1] === "8")){
            multiplier *= 0.95;
            console.log("knight not in center: " + square + " multiplier: " + multiplier);
          }
        }

        const piece2Value = PIECE2_VALUES[piece.type];
        if(piece.color === sideToMove){
          stmMaterial += piece2Value;
        }else{
          oppMaterial += piece2Value;
        }

        const pieceValue = PIECE_VALUES[piece.type];

        // isAttacked() correctly checks all attacked squares including pawn defense
        const isDefended = piece.color === sideToMove
          ? stmGame.isAttacked(square, sideToMove)
          : oppGame.isAttacked(square, opponent);

        if (piece.color === opponent) {
          // Opponent piece: count if defended AND attacked by stm with equal/lesser value
          if (!isDefended) continue;
          const hasValidAttacker = getAttackers(stmGame, square)
            .some(a => PIECE_VALUES[a.piece] <= pieceValue);
          if (hasValidAttacker) attackedCount++;

        } else {
          // Side to move piece: count if defended AND attacker is defended
          if (!isDefended) continue;
          const attackers = getAttackers(oppGame, square)
            .filter(a => PIECE_VALUES[a.piece] <= pieceValue);
          const hasDefendedAttacker = attackers.some(a => 
            oppGame.isAttacked(a.from as Square, opponent)
          );
          if (hasDefendedAttacker) attackedCount++;
        }
      }
    }
    /*stmMaterial = Math.round(stmMaterial * 10)
    oppMaterial = Math.round(oppMaterial * 10)
    if (Math.abs(stmMaterial - oppMaterial) > 7) {
      multiplier *= 1.1;
      console.log("material imbalance: stm " + stmMaterial + " vs opp " + oppMaterial + " multiplier: " + multiplier);
    }
    if (stmMaterial % 10 !== oppMaterial % 10) {
      multiplier *= 1.1;
      console.log("material difference: stm " + stmMaterial + " vs opp " + oppMaterial + " multiplier: " + multiplier);
    }*/
    pieces.sort(a => {
      if (a[0] === "p") return 1;
      if (a[0] === "n") return 2;
      if (a[0] === "b") return 3;
      if (a[0] === "r") return 4;
      if (a[0] === "q") return 5;
      return 0;
    });
    let matchpiececount = 0;
    const piecesNoPawns = pieces.filter(p => p[0] !== "p");
    piecesNoPawns.forEach(p => {
      piecesNoPawns.filter(other => {
        if (p === other) return false;
        if (p[0] !== other[0]) return false;
        if (p[2] === other[2]) return false;
        if (p[1] !== other[1]) return false;
        return true; 
      //note: put in console.logs for multipliers
      }).forEach(match => {
        matchpiececount++;
        console.log("symmetry match: " + p + " vs " + match);
      });
    });
    console.log("total pieces: " + piecesNoPawns.length + " matchpiececount: " + matchpiececount);
    multiplier *= (1 - (matchpiececount / piecesNoPawns.length) * 0.2);
    console.log("symmetry multiplier: " + (1 - (matchpiececount / piecesNoPawns.length) * 0.2) + " multiplier: " + multiplier);

    return [attackedCount, multiplier];
  }

  function countPieceSquares(fen: string): number {
    const fenParts = fen.split(" ");
    const sideToMove = fenParts[1] as "w" | "b";
    const opponent = sideToMove === "w" ? "b" : "w";
    const stmFen = [...fenParts]; stmFen[1] = sideToMove;
    const oppFen = [...fenParts]; oppFen[1] = opponent;

    if (fenParts[3] !== "-") {
      const epSquare = fenParts[3];
      
      if (sideToMove === "w" && !epSquare.endsWith("6")) {
          stmFen[3] = "-";
      }
      if (sideToMove === "b" && !epSquare.endsWith("3")) {
          stmFen[3] = "-";
      }

      if (opponent === "w" && !epSquare.endsWith("6")) {
          oppFen[3] = "-";
      }
      if (opponent === "b" && !epSquare.endsWith("3")) {
          oppFen[3] = "-";
      }
    }
    const stmGame = new Chess(stmFen.join(" "));
    const oppGame = new Chess(oppFen.join(" "));

    /*function getMoves(game: Chess, square: string): { to: string }[] {
      return game.moves({ verbose: true })
        .filter(m => m.from === square)
        .map(m => ({ to: m.to}));
    }*/

    const board = stmGame.board();
    let moveCount = 0;

    for (let rank = 0; rank < 8; rank++) {
      for (let file = 0; file < 8; file++) {
        const piece = board[rank][file];
        if (!piece) continue;
        if(piece.color !== sideToMove) continue;
        if(piece.type === "p"){
          moveCount++;
          continue;
        }else if(piece.type === "k"){
          continue;
        }

        const square = (String.fromCharCode(97 + file) + (8 - rank)) as Square;
        const moves = stmGame.moves({ verbose: true }).filter(m => m.from === square);
        //const moves = getMoves(stmGame, square);
        const unguardedMoves = moves.filter(move => {
          return !oppGame.isAttacked(move.to as Square, opponent);
        }).length;
        moveCount += unguardedMoves;
      }
    }
    return moveCount;
  }

  function countPassedPawns(fen: string): { stm: number; opp: number } {
    const fenParts = fen.split(" ");
    const sideToMove = fenParts[1] as "w" | "b";
    //const opponent = sideToMove === "w" ? "b" : "w";
    const game = new Chess(fen);
    const board = game.board();
    let stmPassed = 0;
    let oppPassed = 0;

    for (let rank = 0; rank < 8; rank++) {
      for (let file = 0; file < 8; file++) {
        const piece = board[rank][file];
        if (!piece || piece.type !== "p") continue;

        const color = piece.color;

        const isPassed = (() => {
          for (let r = 0; r < 8; r++) {
            if (color === "w" && r >= rank) continue;
            if (color === "b" && r <= rank) continue;
            for (let f = file - 1; f <= file + 1; f++) {
              if (f < 0 || f > 7) continue;
              const blocker = board[r][f];
              if (blocker && blocker.type === "p" && blocker.color !== color) {
                return false;
              }
            }
          }
          return true;
        })();

        if (isPassed) {
          if (color === sideToMove) stmPassed++;
          else oppPassed++;
        }
      }
    }

    return { stm: stmPassed, opp: oppPassed };
  }

  /*function getFensFromPgn(pgn: string): string[] {
    const game = new Chess();
    game.loadPgn(pgn);
    const history = game.history({ verbose: true });
    
    const fens: string[] = [];
    const replay = new Chess();
    
    fens.push(replay.fen()); // starting position
    for (const move of history) {
      replay.move(move.san);
      fens.push(replay.fen());
    }
    
    return fens;
  }

  async function getScoresFromFens(fens: string[]): Promise<number[]> {
    let scores: number[] = [];
    for (const fen of fens) {
      const [score] = await predictCPL(fen, 20, true, -91, -41, 10, -80, -40);
      scores.push(score);
      if (scores.length % 10 === 0) {
        console.log(`Processed ${scores.length} FENs`);
      }
    }
    return scores;
  }*/

  async function predictCPL(fen: string, depth: number, usemultipliers: boolean, cpVal1: number, cpVal2: number, cpAdd: number, clarityVal1: number, clarityVal2: number): Promise<[number, number, number, number, number, number, string]> {
    //standard: depth = 18, usemultipliers = true, cpVal1=-91, cpVal2 = -41, cpAdd = 10, clarityVal1 = -80, clarityVal2 = -40
    let score = 0;
    let multiplier = 1;
    const lines = await workerA.getTop6Lines(fen, depth);
    let pieces = countPieceSquares(fen);
    score += pieces;
    let cpCount = 0;
    lines.forEach((line) =>{
      if (line.cp > -9000 && line.cp < 9000){
        if (line.cp - lines[0].cp > cpVal1 && line.cp - lines[0].cp < cpVal2){
          cpCount += cpAdd;
        }

        if (usemultipliers){
          if (line === lines[0] || line.cp + 100 > lines[0].cp){
            const firstMove = line.pv?.split(" ")?.[0];
            const tempGame = new Chess(fen);
            try {
              const move = tempGame.move(firstMove);
              if (move?.captured != undefined) {
                multiplier *= 0.8; 
                console.log("capture multiplier: " + move.san);
                if(line.cp + 30 > lines[0].cp){
                  multiplier *= 0.8;
                  console.log("best move capture multiplier: " + move.san);
                }
              }else if(move.san.includes("+")){
                multiplier *= 0.9;
                console.log("check multiplier: " + move.san);
                if(line.cp + 30 > lines[0].cp){
                  multiplier *= 0.9;
                  console.log("best move check multiplier: " + move.san);
                }   
              }
              if ((move?.from === "e1" || move?.from === "e8") && move?.piece === "k"){
                multiplier *= 0.8;
                console.log("castle/kingmove multiplier: " + move.san);
                if(line.cp + 30 > lines[0].cp){
                  multiplier *= 0.8;
                  console.log("best move castle/kingmove multiplier: " + move.san);
                }
              }
            }catch{} 
          }
        }
      }
    })
    score += cpCount;

    //below is sort of deletable code
    if (Math.abs(lines[0].cp) > 300){
      multiplier *= 1 - (Math.abs(lines[0].cp) - 300) / 1000;
      if (multiplier < 0.6) multiplier = 0.6;
      console.log("cp multiplier: " + multiplier);
    }
    const bestMovePv = lines[0]?.pv?.split(" ")?.[0];
    if (bestMovePv) {
      const tempGame = new Chess(fen);
      try {
        const move = tempGame.move(bestMovePv);

        if (move) {
          const fenParts = fen.split(" ");
          const sideToMove = fenParts[1] as "w" | "b";
          const opponent = sideToMove === "w" ? "b" : "w";

          const oppFenParts = [...fenParts];
          oppFenParts[1] = opponent;
          const oppGame = new Chess(oppFenParts.join(" "));

          const movedPieceValue = PIECE_VALUES[move.piece];

          // Use isAttacked() for reliable attack detection
          const isAttackedAtAll = oppGame.isAttacked(move.from as Square, opponent);

          if (isAttackedAtAll) {
            // Find the lowest value attacker
            const attackers = oppGame
              .moves({ verbose: true })
              .filter(m => m.to === move.from);

            const isAttackedByLesser = attackers.some(
              m => PIECE_VALUES[m.piece] < movedPieceValue
            );

            // Check if defended using isAttacked() from side to move's perspective
            const stmFenParts = [...fenParts];
            stmFenParts[1] = sideToMove;
            const stmGame = new Chess(stmFenParts.join(" "));
            
            const afterFenParts = tempGame.fen().split(" ");
            afterFenParts[1] = sideToMove;
            const stmGameAfter = new Chess(afterFenParts.join(" "));

            const defenders = stmGameAfter
              .moves({ verbose: true })
              .filter(m => m.to === move.from);

            console.log("attackers:", attackers.map(m => m.piece + " from " + m.from));
            console.log("defenders:", defenders.map(m => m.piece + " from " + m.from));
          
            // m.from !== move.to excludes the piece that just moved from being its own defender

            /*const defenders = oppGame // oppGame has opponent to move
              .moves({ verbose: true })
              .filter(m => m.to === move.from); // these are opponent moves TO the square = attackers*/

            // For defenders, flip: stmGame has sideToMove to move
            // but we need pieces that COVER move.from, not pieces ON move.from
            // Use the oppFen but ask which stm pieces attack that square:
            const isDefended = stmGame.isAttacked(move.from as Square, sideToMove);
            

            const isUndefendedAndAttacked = !isDefended;

            if (isAttackedByLesser) {
              multiplier *= 0.8;
              console.log("attacked piece multiplier: " + move.san);
            }else if (isUndefendedAndAttacked){//move involves moving piece attacked by opp piece of less value
              multiplier *= 0.8;
              console.log("hanging piece multiplier: " + move.san);
            }else{//move involves moving hanging piece
              /*const numberOfDefenders = isDefended
              ? stmGame.moves({ verbose: true }).filter(m => m.to === move.from).length
              : 0;*/
              const numberOfDefenders = defenders.length;
              const numberOfAttackers = attackers.length;
              if (numberOfAttackers > numberOfDefenders) {
                multiplier *= 0.8;
                console.log("overwhelmed piece multiplier: " + move.san + " attackers: " + attackers.map((m) => m.piece).join(", ") + " defenders: " + defenders.map((m) => m.piece).join(", "));
              }else{
                console.log("piece not overwhelmed: " + move.san + " attackers: " + attackers.map((m) => m.piece).join(", ") + " defenders: " + defenders.map((m) => m.piece).join(", "));
              }
            }
          }
          //if move threatens a capture of an opponent piece
          const afterFenParts = tempGame.fen().split(" ");
          afterFenParts[1] = sideToMove;
          const afterGame = new Chess(afterFenParts.join(" "));

          const allMovesFromTo = afterGame.moves({ verbose: true }).filter(m => m.from === move.to);
          //console.log("allMovesFromTo:", allMovesFromTo);

          const threatenedSquares = allMovesFromTo.map(m => m.to);

          const isThreateningCapture = threatenedSquares.some(sq => {
            const targetPiece = afterGame.get(sq as Square);
            if(targetPiece?.type === "k") return false; // don't consider moves that threaten the king as threatening captures for this multiplier
            return targetPiece &&
              targetPiece.color !== sideToMove &&
              PIECE_VALUES[targetPiece.type] > movedPieceValue;
          });

          if (isThreateningCapture) {

            multiplier *= 0.8;
            console.log("threatening capture multiplier: " + move.san);
            console.log("threatened squares:", threatenedSquares);
            console.log("pieces on threatened squares:", threatenedSquares.map(sq => ({ sq, piece: tempGame.get(sq as Square) })));
          }else{
            console.log("not threatening capture: " + move.san);
            console.log("threatened squares:", threatenedSquares);
            console.log("pieces on threatened squares:", threatenedSquares.map(sq => ({ sq, piece: tempGame.get(sq as Square) })));
          }
        }
      } catch {}
    }
    //above is sort of deletable code

    let clarity = 25;
    if(lines[1] !== undefined){
      //lines1-lines0 = negative, lines0-lines1 = positive
      if(lines[1].cp - lines[0].cp <= clarityVal1){
        clarity = clarity - Math.trunc(((lines[0].cp - lines[1].cp) + clarityVal1) / 5);
      }else if (lines[1].cp - lines[0].cp >= clarityVal2){
        clarity = clarity - Math.trunc(((clarityVal2 * -1) - (lines[0].cp - lines[1].cp)) / 2);
      }
      if (clarity < 0) clarity = 0;
      score += clarity;
    }
    //5 and 2 above are changeable as well

    let onslaught = -10;
    const [attackedCount, mults] = countAttackedPieces(fen);
    //console.log("mults: " + mults);
    multiplier *= mults;
    onslaught += attackedCount * 10;
    if (onslaught < 0){
      onslaught = 0;
    }
    const { stm, opp } = countPassedPawns(fen);
    const pps = (stm + opp) * 10;
    onslaught += pps;//adds passed pawns
    //-10, 10 and 10 are changeable as well
    score += onslaught;

    score = Math.round(score * multiplier);
    multiplier = Math.round(multiplier * 100) / 100;

    const bestMove = lines[0]?.pv?.split(" ")?.[0] || "";
    return [score, pieces, cpCount, clarity, onslaught, multiplier, bestMove];
  }

  async function chooseFiveFens(): Promise<string[]> {
    let daDailyFens = await extractFENsFromGames(pgnData,94, "None", 10);
    let chosenFens: string[] = [];
    let chosenMoves: string[] = [];
    let chosenFens2: string[] = [];
    let chosenMoves2: string[] = [];
    let chosenScores2: number[] = [];
    const chosenStats2: {fen: string, score: number, pieces: number, cpCount: number, clarity: number, onslaught: number, multiplier: number}[] = [];
    const chosenScores: number[] = [];
    const chosenStats: {fen: string, score: number, pieces: number, cpCount: number, clarity: number, onslaught: number, multiplier: number}[] = [];
    for (let i = 0; i < 100; i++){
      const newFen = daDailyFens[Math.floor(Math.random() * daDailyFens.length)];
      if ((!newFen) || (chosenFens.includes(newFen))){
        console.log("No fen/duplicate fen found, skipping iteration " + i);
        continue;
      }

      let [score, pieces, cpCount, clarity, onslaught, multiplier, bestMove] = await predictCPL(newFen, 8, true, -91, -41, 10, -80, -40);
      /*if (score > 60 && score > Math.min(...chosenScores)){
        [score, pieces, cpCount, clarity, onslaught, multiplier] = await predictCPL(newFen, 18, true, -91, -41, 10, -80, -40);
      }
      if (score > 60 && score > Math.min(...chosenScores)){
        [score, pieces, cpCount, clarity, onslaught, multiplier] = await predictCPL(newFen, 21, true, -91, -41, 10, -80, -40);
      }
      if (score > 60 && score > Math.min(...chosenScores)){
        [score, pieces, cpCount, clarity, onslaught, multiplier] = await predictCPL(newFen, 24, true, -91, -41, 10, -80, -40);
      }*/
      if (chosenFens.length < 20) {
        if(!chosenFens.includes(newFen)){
          chosenFens.push(newFen);
          chosenScores.push(score);
          chosenMoves.push(bestMove);
          chosenStats.push({fen: newFen, score, pieces, cpCount, clarity, onslaught, multiplier});
          console.log ("Chosen fen " + newFen + " with score " + score);
          const formatted = chosenFens.map((_,index) => `: ${chosenScores[index]} Calculation: ${chosenStats[index].pieces}/25 Decision: ${chosenStats[index].cpCount}/20 Clarity: ${chosenStats[index].clarity}/25 Onslaught: ${chosenStats[index].onslaught}/30 Mult: ${chosenStats[index].multiplier}`)
            .join("\n");
          setPosList(formatted);
        }
      }else if (score > Math.min(...chosenScores)) {
        if(!chosenFens.includes(newFen)){
          const minIndex = chosenScores.indexOf(Math.min(...chosenScores));
          chosenFens[minIndex] = newFen;
          console.log ("Replacing " + chosenScores[minIndex] + " with score " + score);
          chosenScores[minIndex] = score;
          chosenMoves[minIndex] = bestMove;
          chosenStats[minIndex] = {fen: newFen, score, pieces, cpCount, clarity, onslaught, multiplier};
          const formatted = chosenFens.map((_, index) => `: ${chosenScores[index]} Calculation: ${chosenStats[index].pieces}/25 Decision: ${chosenStats[index].cpCount}/20 Clarity: ${chosenStats[index].clarity}/25 Onslaught: ${chosenStats[index].onslaught}/30 Mult: ${chosenStats[index].multiplier}`)
            .join("\n");
          setPosList(formatted);
        }else {
          console.log("duplicate fen: " + newFen + " " + chosenFens + " " + chosenFens.includes(newFen));
        }
      }else{
        //console.log (score + " was not higher than " + Math.min(...chosenScores));
      }
      console.log(score + " " + pieces + " " + cpCount + " " + clarity + " " + onslaught + " " + multiplier + " " + newFen);
      console.log(i);
    }
    for (let i = 0; i < 20; i++){
      let newFen = chosenFens[i];
      let [score, pieces, cpCount, clarity, onslaught, multiplier, bestMove] = await predictCPL(newFen, 16, true, -91, -41, 10, -80, -40);
      if (chosenFens2.length < 5) {
        if(!chosenFens2.includes(newFen)){
          chosenFens2.push(newFen);
          chosenScores2.push(score);
          chosenMoves2.push(bestMove);
          chosenStats2.push({fen: newFen, score, pieces, cpCount, clarity, onslaught, multiplier});
          console.log ("Chosen fen " + newFen + " with score " + score);
          const formatted = chosenFens2.map((_,index) => `: ${chosenScores2[index]} Calculation: ${chosenStats2[index].pieces}/25 Decision: ${chosenStats2[index].cpCount}/20 Clarity: ${chosenStats2[index].clarity}/25 Onslaught: ${chosenStats2[index].onslaught}/30 Mult: ${chosenStats2[index].multiplier}`)
            .join("\n");
          setPosList(formatted);
        }
      }else if (score > Math.min(...chosenScores2)) {
        if(!chosenFens2.includes(newFen)){
          const minIndex = chosenScores2.indexOf(Math.min(...chosenScores2));
          chosenFens2[minIndex] = newFen;
          console.log ("Replacing " + chosenScores2[minIndex] + " with score " + score);
          chosenScores2[minIndex] = score;
          chosenMoves2[minIndex] = bestMove;
          chosenStats2[minIndex] = {fen: newFen, score, pieces, cpCount, clarity, onslaught, multiplier};
          const formatted = chosenFens2.map((_, index) => `: ${chosenScores2[index]} Calculation: ${chosenStats2[index].pieces}/25 Decision: ${chosenStats2[index].cpCount}/20 Clarity: ${chosenStats2[index].clarity}/25 Onslaught: ${chosenStats2[index].onslaught}/30 Mult: ${chosenStats2[index].multiplier}`)
            .join("\n");
          setPosList(formatted);
        }else {
          console.log("duplicate fen: " + newFen + " " + chosenFens + " " + chosenFens2.includes(newFen));
        }
      }
    }
    setDailyFens(chosenFens2);
    setFenScores(chosenScores2);
    setDailyBestMoves(chosenMoves2);
    return chosenFens2;
  }

  async function chooseFirstFen(opening: string = "None"): Promise<string> {
    const daFens = await getFENsForOpening(opening);
    setFens(daFens);

    if (daFens.length === 0) return "";

    let attempts = 0;
    while (attempts < Math.min(daFens.length * 3, 100)) {
      const newFen = daFens[Math.floor(Math.random() * daFens.length)];
      if (!newFen) { attempts++; continue; }
      const evalB = await workerA.getEval(newFen, 10);
      const targetEval = stake >= 2 ? -100 : 30;
      const targetEval2 = stake >= 2 ? -200 : -30;
      if (evalB >= targetEval2 && evalB <= targetEval) return newFen;
      attempts++;
    }

    return daFens[Math.floor(Math.random() * daFens.length)];
  }

  function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
    const timeout = new Promise<T>(resolve => setTimeout(() => resolve(fallback), ms));
    return Promise.race([promise, timeout]);
  }

  async function resolveEval(fen: string, startDepth: number = 18, fallbackeval: number): Promise<[number, string]> {
    let daEval = 1101;
    let mate = "";
    console.log("resolving eval of " + fen);
    if(resolvedFens.includes(fen)){
      const index = resolvedFens.indexOf(fen);
      daEval = parseFloat(resolvedFens[index + 1]);
      mate = resolvedFens[index + 2];
      console.log("skipping already resolved fen: " + fen + daEval + mate);
    }else{
      while (Math.abs(daEval) > 1100 && startDepth < 26){
        console.log("not yet resolved: " + startDepth + " " + fallbackeval);
        startDepth += 10;
        daEval = await withTimeout(
          workerB.getEval(fen, startDepth),
          3000,
          fallbackeval
        );
        if(Math.abs(daEval) > 1100 || daEval === fallbackeval){
          console.log("resolveworker timed out at depth: " + startDepth);
          break; // stop retrying if we timed out
        }
      }
      if(Math.abs(daEval) < 1101){
        console.log("resolve success: " + daEval + " depth: " + startDepth);
        if (Math.trunc(daEval) !== daEval) {
          const bline = await workerB.getBestLine(fen, startDepth);
          if(bline){
            if(bline.mate) mate = bline.pv;
          }
        }
      }else{
        console.log("resolve failure: " + daEval);
      }
      setResolvedFens(prev =>
        prev.concat([fen, daEval.toString(), mate])
      );
    }
    return [daEval, mate];
  }

  async function saveAndRankResult(dailyScore: number, accuracy: number) {
    if (!user) return;

    const dailyId = new Date().toISOString().split("T")[0];
    const today = new Date().toISOString().split("T")[0];
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];

    // ✅ Query BEFORE inserting so the new score isn't in the list yet
    const { data: allScores } = await supabase
      .from("daily_game_results")
      .select("daily_score")
      .eq("user_id", user.id)
      .order("daily_score", { ascending: false });

    const { data: todayScores } = await supabase
      .from("daily_game_results")
      .select("daily_score")
      .eq("user_id", user.id)
      .gte("created_at", today)
      .order("daily_score", { ascending: false });

    const { data: weekScores } = await supabase
      .from("daily_game_results")
      .select("daily_score")
      .eq("user_id", user.id)
      .gte("created_at", weekAgo)
      .order("daily_score", { ascending: false });

    // Insert after querying
    const { error } = await supabase
      .from("daily_game_results")
      .insert({ user_id: user.id, daily_score: dailyScore, daily_id: dailyId, accuracy });

    if (error) { console.error(error); return; }

    if (!allScores || !todayScores || !weekScores) return;

    // Rank = number of existing scores strictly higher than new score + 1
    const rankIn = (scores: { daily_score: number }[]) =>
      scores.filter(s => s.daily_score > dailyScore).length + 1;

    setRankInfo({
      today:   { rank: rankIn(todayScores), total: todayScores.length + 1 },
      week:    { rank: rankIn(weekScores),  total: weekScores.length + 1  },
      allTime: { rank: rankIn(allScores),   total: allScores.length + 1   },
    });
  }
  function getWinProbability(v: number) {
    if(Math.floor(v) !== v) return (v > 0) ? 1 : 0; //adjusting if mate
    return v < 0 ? 1 - (0.5 + 0.5 * (1 - Math.exp(-0.003615 * -v))) : 0.5 + 0.5 * (1 - Math.exp(-0.003615 * v));
  }
  function calculateWinProbDiff(ourEvalCP: number, bestEvalCP: number) {
    //check for mate
    //if(Math.floor(bestEvalCP) !== bestEvalCP) bestEvalCP = bestEvalCP > 0 ? 1000 : -1000;
    //fix - make sure adjusting if mate works

    /*if(bestEvalCP > 1000){
      ourEvalCP = ourEvalCP / (bestEvalCP/1000);
      bestEvalCP = 1000;
    }*/

    // 1. Define the win probability function (sigmoidal curve)
    // evalCP must be from the perspective of the player making the move
    /*const getWinProbability = (v: number) => {
      if(Math.floor(v) !== v) return (v > 0) ? 1 : 0; //adjusting if mate
      return v < 0 ? 1 - (0.5 + 0.5 * (1 - Math.exp(-0.003615 * -v))) : 0.5 + 0.5 * (1 - Math.exp(-0.003615 * v));
    };*/
    //console.log("-713 " + getWinProbability(-713));
    //console.log("-39 " + getWinProbability(-39));
    

    // 2. Convert raw centipawn evaluations to win probabilities
    const ourWinProb = getWinProbability(ourEvalCP);
    const bestWinProb = getWinProbability(bestEvalCP);

    // 3. Calculate the drop in win probability
    // If you played the best move, the drop is 0
    //const probDrop = Math.max(0, bestWinProb - ourWinProb);
   

    // 4. Map the drop to an accuracy score using an exponential decay
    // Chess.com curves this so small mistakes don't immediately tank the score
    //let accuracy = 100 * Math.exp(-4.5 * probDrop);

    // 5. Round to 1 decimal place (or Math.round for integers)
    //console.log("RETURNING ACCURACY " + Math.round(accuracy * 10));
    //return Math.round(accuracy * 10);
    console.log("RETURNING WINDIFF " + (100 * (bestWinProb - ourWinProb)));
    return 100 * (bestWinProb - ourWinProb);
  }

  async function dailyNext(fenBeforeMove: string, playerMove: string, fiveFens: string[], fenIndex: number) {
    const chessGame = chessGameRef.current;
    if (!chessGame) {
      console.log("chessGame is not available"); 
      return;
    }
    let tryFenGame = tryFenRef.current;
    if (!tryFenGame) {
      tryFenGame = new Chess(fenBeforeMove);
    }
    let ourEval = -1 * await workerC.getEval(chessGame.fen(), 20);
    const stockfishSetup = dailyBestMoves[fenIndex];
    let bestEval = ourEval;
    let stockfishMove = stockfishSetup;
    if(stockfishMove !== playerMove){
      tryFenGame.load(fenBeforeMove);
      tryFenGame.move({from: stockfishMove.substring(0, 2), to: stockfishMove.substring(2, 4), promotion: 'q'});
      bestEval = -1 * await workerD.getEval(tryFenGame.fen(), 20);
      console.log(stockfishMove + " not equals " + playerMove);
    }else{
      console.log(stockfishMove + " equals " + playerMove);
    }

    let thisaccuracy = Math.round((100 * Math.exp((ourEval - bestEval) / 200)) * 10);
    if(thisaccuracy > 1000){
      console.log("Brilliant move! " + playerMove + " Eval: " + ourEval + " Best Eval: " + bestEval + " Accuracy: " + thisaccuracy/10);
      if (thisaccuracy > 1100 && Math.abs(bestEval) < 200){
        thisaccuracy = 1100;
      }else thisaccuracy = 1000;
    }
    if (thisaccuracy > 1000){
      setBColors(prev => [...prev, "rgb(0, 251, 255)"]);
    }else if (thisaccuracy === 1000){
      setBColors(prev => [...prev, "rgb(0, 255, 55)"]);
    }else if (thisaccuracy > 750){
      setBColors(prev => [...prev, "rgb(0, 137, 7)"]);
    }else if (thisaccuracy > 550){
      setBColors(prev => [...prev, "rgb(255, 213, 0)"]);
    }else if (thisaccuracy > 300){
      setBColors(prev => [...prev, "rgb(255, 114, 0)"]);
    }else{
      setBColors(prev => [...prev, "rgb(255, 0, 0)"]);
    }
    if(thisaccuracy >= 800 && fenScores[movesplayed] >= 80 && !userProgress.unlocked_achievements?.includes("The 80 80 Rule")){
      setShowPopup("Achievement unlocked! " + "The 80 80 Rule");
      stopPopup();
      const { data, error } = await supabase
        .rpc('unlock_achievement', { 
          p_user_id: user!.id, 
          p_achievement_name: "The 80 80 Rule"
        });
      if(error){
        console.log(data + " " + error);
      }
    }
    const displayAccuracy = Math.round(((accuracy * (movesplayed) + thisaccuracy) / (movesplayed + 1)));
    if (movesplayed !== 0){
      setAccuracy(displayAccuracy);
    }else{
      setAccuracy(thisaccuracy);
    }
    console.log("Accuracy " + accuracy + " this: " + thisaccuracy + " Moves: " + movesplayed);
    if (thisaccuracy > 1000){
      setShowEffex("Brilliant Move! Accuracy: " + thisaccuracy/10);
    }else{
      setShowEffex("Accuracy: " + thisaccuracy/10);
    }
    stopEffex();
    setStreakMsg("Current Accuracy: " + displayAccuracy/10);
    setFenIndex(prev => prev + 1);
    setBPosHistory(prev => [...prev, chessGame.fen()]);
    setEvalHistory(prev => [...prev, thisaccuracy]);
    if (fenIndex + 1 < fiveFens.length) {
      chessGame.load(fiveFens[fenIndex + 1]);
      setBigChessPosition(chessGame.fen());
      highlightKingSquare(chessGame, "daily");
    }else{
      const dailyScore = (displayAccuracy * (fenScores.reduce((a, b) => a + b, 0)) / 2500);
      const displayScore = Math.round(dailyScore);
      await saveAndRankResult(dailyScore, displayAccuracy/10);
      //dailyTriggerEnd("Daily Challenge Completed! Final Accuracy: " + displayAccuracy/10 + ". Final Score: " + displayScore, displayAccuracy/10, dailyScore);
      dailyTriggerEnd("Daily Challenge Completed! Final Accuracy: " + displayAccuracy/10 + ". Final Score: " + displayScore);
    }
    return;
  }

  function uciToSan(uciMove: string, fen: string): string {
    const chesssGame = new Chess(fen);
    const move = chesssGame.move({ from: uciMove.substring(0, 2), to: uciMove.substring(2, 4), promotion: 'q' });
    return move.san;
  }

  async function generateBranchMove(fen: string): Promise<string[]>{
    let uciFen: string[] = [];
    const genGame = new Chess(fen);
    const lines = await workerA.getTop6Lines(genGame.fen(), 16);
    if(!lines[1].cp) lines[1] = lines[0];
    if(!lines[2].cp) lines[2] = lines[1];
    let sidetomove = genGame.fen().split(" ")[1];
    if (sidetomove === "b") {
      const temp = lines[0];
      lines[0] = lines[2];
      lines[2] = temp;
    }
    let secondaccuracy = 0;
    let thirdaccuracy = 0;
    if (sidetomove === "b"){
      secondaccuracy = Math.round((100 * Math.exp((-(lines[1].cp - lines[0].cp)) / 200)));
      thirdaccuracy = Math.round((100 * Math.exp((-(lines[2].cp - lines[0].cp)) / 200)));
    }else{
      secondaccuracy = Math.round((100 * Math.exp((lines[1].cp - lines[0].cp) / 200)));
      thirdaccuracy = Math.round((100 * Math.exp((lines[2].cp - lines[0].cp) / 200)));
    }
    let thirdprobability = 0;
    let probability = 50 + (100 - secondaccuracy);
    if (probability > 100) probability = 100;
    thirdprobability = 50 + (secondaccuracy - thirdaccuracy);
    if (thirdprobability > 100) thirdprobability = 100;
    if (Math.random() * 100 < probability){
      genGame.move(lines[0].pv.split(" ")[0]);
      uciFen.push(lines[0].pv.split(" ")[0]);
      console.log("uciFen push " + lines[0].pv.split(" ")[0]);
      uciFen.push(genGame.fen());
    } else {
      //thirdaccuracy = Math.round((100 * Math.exp((lines[2].cp - lines[0].cp) / 200)) * 10);
      if (Math.random() * 100 < thirdprobability){
        genGame.move(lines[1].pv.split(" ")[0]);
        uciFen.push(lines[1].pv.split(" ")[0]);
        console.log("uciFen push " + lines[1].pv.split(" ")[0]);
        uciFen.push(genGame.fen());
      } else {
        genGame.move(lines[2].pv.split(" ")[0]);
        uciFen.push(lines[2].pv.split(" ")[0]);
        console.log("uciFen push " + lines[2].pv.split(" ")[0]);
        uciFen.push(genGame.fen());
      }
    }
    return uciFen;
  }

  async function getOpeningMaxPly(opening: string): Promise<number> {
    let openingMinPly = 4;
    if(userProgress.openings_level_2?.includes(opening)){
      openingMinPly = 7;
    }else if(userProgress.openings_level_3?.includes(opening)){
      openingMinPly = 10;
    }else if(userProgress.openings_level_4?.includes(opening)){
      openingMinPly = 20;
    }
    return openingMinPly;
  }

  async function valueMove(attackerValues: number[], defenderValues: number[], startValue: number, moverValue: number): Promise<number> {
    /**
     * Attacking side: opponent
     * Defending side: player moving OR sacrificing
     */
    let isMyTurn = false;
    let ourPieces = attackerValues;
    let daStarted = false;
    while(ourPieces.length > 0){
      console.log("iteration");
      //each side will capture if any even amount of captures is nonnegative
      
      let stmPieces = attackerValues;
      let oppPieces = defenderValues;
      if (isMyTurn === true){
        [stmPieces, oppPieces] = [oppPieces, stmPieces];
      }
      let thisValue = 0;
      if (daStarted === false){
        oppPieces.unshift(moverValue);
        console.log(oppPieces + " | " + stmPieces);
      }
      let currentValue = oppPieces[0];
      console.log("evaluating should I take " + currentValue + " with " + stmPieces + " against " + oppPieces);
      while (stmPieces.length > 0){
        thisValue += oppPieces[0];
        oppPieces = oppPieces.slice(1);
        if(oppPieces.length > 0){
          thisValue -= stmPieces[0];
        }
        stmPieces = stmPieces.slice(1);
        if(thisValue >= 0) break;
      }
      if(thisValue >= 0){
        startValue += isMyTurn ? currentValue : -1 * currentValue;
        if (isMyTurn === false){
          //if(daStarted === true) 
          defenderValues = defenderValues.slice(1);
          ourPieces = defenderValues;
        }else{
          attackerValues = attackerValues.slice(1);
          ourPieces = attackerValues;
        }
        isMyTurn = isMyTurn ? false : true;
        if(daStarted === false) daStarted = true;
        console.log("end of iteration. " + attackerValues + " | " + defenderValues);
      }else{
        break;
      }
    }
    
    return startValue;
  }
  
  async function validateBeginMove(playerMove: string){
    while (nonePVRef.current === ""){
      console.log("waiting for nonePV");
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const stockMove = nonePV.split(" ")[0];
    //const playerMoveSAN = ucitoSan(playerMove);
    let thisaccuracy = 1000;
    console.log("BEGIN STEP1 " + stockMove + playerMove);
    if(stockMove !== playerMove){
      let ourEval = -10000;
      try{
        const chessGame = new Chess(beginPosition);
        chessGame.move({from: playerMove.substring(0, 2) as Square, to: playerMove.substring(2, 4) as Square});
        ourEval = -1 * await workerD.getEval(chessGame.fen(), 18);
      }catch{
        console.log("ERROR!!");
      }
      while (stockEvalRef.current === undefined){
        console.log("waiting for stockEval");
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      const bestEval = -1 * stockEvalRef.current;
      thisaccuracy = Math.round((100 * Math.exp((ourEval - bestEval) / 200)) * 10);
      console.log("BEGIN STEP3 " + ourEval + " " + bestEval + " " + thisaccuracy);
    }
    if(thisaccuracy > 850){
      setCheckCount(checkCount + 1);
      if(checkCount > 4){
        if(phase === 2 || phase === 3){await mateRunThru(phase);}
        setPhase(phase + 1);
      }
      setErrorPhase(0);
    }else{
      setShowEffex("Not Correct");
      if(errorPhase === 0){//highlight square
        setBeginSquares({
          [stockMove.substring(0, 2) as Square]: {
            backgroundColor: 'rgba(255,0,0,0.2)'
          }
        }); 
      }else{//show move
        const startSquare = stockMove.substring(0, 2) as Square;
        const endSquare = stockMove.substring(2, 4) as Square;
        setBeginSquares({
          [startSquare]: {
            backgroundColor: 'rgba(255,0,0,0.2)'
          }
        });
        setBeginArrows(prev => [...prev, {
          startSquare: startSquare, endSquare: endSquare, color: "#4caf50"
        }]);
      }
      setErrorPhase(errorPhase + 1);
    }
  }

  async function chooseBFen(beforeFen: string, playerMove: string){
    console.log(phase + " P|C " + checkCount);
    //chessGameRef.current = new Chess();
    const chessGame = chessGameRef.current;
    if(!chessGame){
      console.log("NO CHESSGAME!!");
      return;
    }
    if(isBeginFirstMove === true){
      if(beforeFen !== ""){
        setIsBeginFirstMove(false);
        console.log("yurt");
        return;
      }
    }else{
      validateBeginMove(playerMove);
      console.log("yort");
    }
    if(phase === 1 || phase === 0){
      chessGame.load("1rk5/8/8/8/4K3/8/8/8 w - - 0 1");
      chessGameRef.current = chessGame;
      setBeginPosition(chessGame.fen());
      setBeginSquares({
        ["e4" as Square]: {
          backgroundColor: 'rgba(255,0,0,0.2)'
        }
      });
      setBeginText("Kings can move 1 square in any direction. Click on the king to move it.");
      //while (chessGameRef.current.fen() === "1rk5/8/8/8/4K3/8/8/8 w - - 0 1"){
      while (beginPositionRef.current === "1rk5/8/8/8/4K3/8/8/8 w - - 0 1"){
        console.log("waiting " + chessGameRef.current.fen() + " " + chessGameRef.current);
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      setShowEffex("✅");
      stopEffex();
      setPhase(2);

      chessGame.load("8/8/2k1q3/8/8/2K1Q3/8/8 w - - 0 1");
      setBeginPosition(chessGame.fen());
      setBeginSquares({
        ["e3" as Square]: {
          backgroundColor: 'rgba(255,0,0,0.2)'
        }
      });
      setBeginText("Queens can move in any direction. Capture the enemy Queen.");
      await new Promise(resolve => setTimeout(resolve, 50));
      while (beginPositionRef.current !== "8/8/2k1Q3/8/8/2K5/8/8 b - - 0 1"){
        if(beginPositionRef.current !== "8/8/2k1q3/8/8/2K1Q3/8/8 w - - 0 1"){
          setBeginPosition("8/8/2k1q3/8/8/2K1Q3/8/8 w - - 0 1");
          chessGameRef.current = new Chess("8/8/2k1q3/8/8/2K1Q3/8/8 w - - 0 1");
          setShowEffex("Not Correct");
          stopEffex();
        }
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      setShowEffex("✅");
      stopEffex();
      console.log("KINGQUEEN");
    }
    setBeginArrows([]);
    console.log("phase now" + phase);
    if(phase === 2){}else if(phase === 3){
      console.log("ROOKKING");
    }
  }

  async function mateRunThru(phase: number){
    if(phase === 2){}else{}
  }

  async function chooseFen(fenBeforeMove: string, playerzMove: string) {
    const playerMove = uciToSan(playerzMove, fenBeforeMove);
    const chessGame = chessGameRef.current;
    if (!chessGame) return;
    const tryFenGame = tryFenRef.current;
    if (!tryFenGame) return;
    let ourOldEval = oldEval;
    if(movesplayed === 0) ourOldEval = startingEval;
    let evalA = evalHistory[evalHistory.length - 1], displayAccuracy = 0, disbrilcounter = brilcounter, disbmcounter = bmcounter;

    if(isChallenge !== ""){
      if(fenBeforeMove === "rnbqkb1r/pp2ppp1/2p2n1p/6N1/3P4/8/PPP2PPP/R1BQKBNR w KQkq - 0 6" && playerMove === "Nxf7" && !userProgress.unlocked_achievements?.includes("Because I said so")){
        setShowPopup("Achievement unlocked! " + "Because I said so");
        stopPopup();
        const { data, error } = await supabase
          .rpc('unlock_achievement', { 
            p_user_id: user!.id, 
            p_achievement_name: "Because I said so"
          });
        if(error){
          console.log(data + " " + error);
        }
      }
      console.log("Evaluating challenge move: " + isChallenge);
      const stockfishSetup = nonePVRef.current;
      let ourEval = -10000;
      let bestEval = ourEval;
      const pvb = stockfishSetup;
      const stockfishMove = pvb?.split(" ")?.[0];
      const stockfishMoveSAN = uciToSan(stockfishMove, fenBeforeMove);
      if(stockfishMoveSAN !== playerMove){       
        ourEval = -1 * await workerC.getEval(chessGame.fen(),20);
        while (stockEvalRef.current === undefined){
          console.log("waiting for stockEval");
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        bestEval = -1 * stockEvalRef.current;
        console.log(stockfishMove + " not equals " + playerMove);
      }else{
        while (stockEvalRef.current === undefined){
          console.log("waiting for stockEval");
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        bestEval = -1 * stockEvalRef.current;
        ourEval = bestEval;
        console.log(stockfishMoveSAN + " equals " + playerMove);
      }
      if(ourEval - bestEval >= -30){
        console.log("good challenge response: " + ourEval + " " + bestEval);
        updateChallengeLine(gameOpening, isChallenge, playerMove);
        setDif(100);
        setShowEffex("Good Move ✅ +100 eval");
        //fix -- show analysis on small board?
        stopEffex();
        let thisaccuracy = 1000;
        setBColors(prev => [...prev, "rgb(0, 255, 55)"]);
        displayAccuracy = Math.round(((accuracy * (movesplayed) + thisaccuracy) / (movesplayed + 1)));
        if (movesplayed !== 0){
          setAccuracy(displayAccuracy);
        }else{
          setAccuracy(thisaccuracy);
        }
        console.log("Accuracy " + accuracy + " this: " + thisaccuracy + " Moves: " + movesplayed);
        evalA += 100;
      }else if(ourEval - bestEval >= -50){
        console.log("acceptable challenge response: " + ourEval + " " + bestEval);
        setDif(25);
        setShowEffex("Acceptable Move 👍 +25 eval");
        //fix -- show analysis on small board?
        stopEffex();
        let thisaccuracy = 850;
        setBColors(prev => [...prev, "rgb(0, 137, 7)"]);
        displayAccuracy = Math.round(((accuracy * (movesplayed) + thisaccuracy) / (movesplayed + 1)));
        console.log("Accuracy " + accuracy + " this: " + thisaccuracy + " Moves: " + movesplayed);
        if (movesplayed !== 0){
          setAccuracy(displayAccuracy);
        }else{
          setAccuracy(thisaccuracy);
        }
        evalA += 25;
      }else{
        console.log("bad challenge response: " + ourEval + " " + bestEval);
        const diff = stake >= 5 ? -150 : -100
        setDif(diff);
        setShowEffex("Bad Move ❌ " + diff + " eval");
        stopEffex();
        let thisaccuracy = 0;
        setBColors(prev => [...prev, "rgb(125, 0, 0)"]);
        displayAccuracy = Math.round(((accuracy * (movesplayed) + thisaccuracy) / (movesplayed + 1)));
        console.log("Accuracy " + accuracy + " this: " + thisaccuracy + " Moves: " + movesplayed);
        if (movesplayed !== 0){
          setAccuracy(displayAccuracy);
        }else{
          setAccuracy(thisaccuracy);
        }
        evalA += diff;
      }
      setEvalHistory(prev => [...prev, evalA]);
    }else if (reqMove !== "none"){
      if (playerMove === reqMove){
        setDif(50);
        setShowEffex("Correct ✅ +50 eval");
        stopEffex();
        let thisaccuracy = 1000;
        setBColors(prev => [...prev, "rgb(0, 255, 55)"]);
        displayAccuracy = Math.round(((accuracy * (movesplayed) + thisaccuracy) / (movesplayed + 1)));
        if (movesplayed !== 0){
          setAccuracy(displayAccuracy);
        }else{
          setAccuracy(thisaccuracy);
        }
        evalA += 50;
      }else{
        const diff = stake >= 5 ? -75 : -50
        setDif(diff);
        setShowEffex("Incorrect ❌ (" + reqMove + ") " + diff + " eval");
        stopEffex();
        let thisaccuracy = 0;
        setBColors(prev => [...prev, "rgb(125, 0, 0)"]);
        displayAccuracy = Math.round(((accuracy * (movesplayed) + thisaccuracy) / (movesplayed + 1)));
        if (movesplayed !== 0){
          setAccuracy(displayAccuracy);
        }else{
          setAccuracy(thisaccuracy);
        }
        evalA += diff;
      }
      setEvalHistory(prev => [...prev, evalA]);
    }else{
      while (nonePVRef.current === ""){
        console.log("waiting for nonePV");
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      const stockfishSetup = nonePVRef.current;
      let ourEval = -10000, bestEval = -10000, stockMate = "", ourMate = "", streaker = currentStreak;
      const pvb = stockfishSetup;
      const stockfishMove = pvb?.split(" ")?.[0];
      const stockfishMoveSAN = uciToSan(stockfishMove, fenBeforeMove);
      if(stockfishMoveSAN !== playerMove){
        ourEval = -1 * await workerC.getEval(chessGame.fen(), 20);
        if(Math.abs(ourEval) > 1000){
          const [daOurEval, potMate] = await resolveEval(chessGame.fen(), 16, ourEval * -1);
          ourEval = -1 * daOurEval;
          ourMate = potMate;
        }
        tryFenGame.load(fenBeforeMove);
        try{
          tryFenGame.move({from: stockfishMove.substring(0, 2), to: stockfishMove.substring(2, 4), promotion: 'q'});
        }catch (Exception){
          console.log(Exception + " EXCEPTION");
        }
        while (stockEvalRef.current === undefined){
          console.log("waiting for stockEval");
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        bestEval = -1 * stockEvalRef.current;
        if(Math.abs(bestEval) > 1000){
          const [daBestEval, potMate] = await resolveEval(tryFenGame.fen(), 16, bestEval * -1);
          bestEval = -1 * daBestEval;
          stockMate = potMate;
        }
        console.log(stockfishMove + " not equals " + playerMove);
      }else{
        while (stockEvalRef.current === undefined){
          console.log("waiting for stockEval");
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        ourEval =  -1 * stockEvalRef.current;
        bestEval = ourEval;
        console.log(stockfishMoveSAN + " equals " + playerMove);
      }
      let doublemessage = false, bonus = 0;
      let disHighestStreak = highestStreak;
      disbrilcounter = brilcounter, disbmcounter = bmcounter;
      let missedmate = false, generatedmate = false, lostEval = 0;
      if(Math.trunc(ourEval) === ourEval && Math.trunc(bestEval) !== bestEval){
        console.log("Player missed mate" + ourEval + " " + bestEval);
        setCurrentStreak(0);
        setStreakMsg("Current Streak: 0");
        console.log("Streak ended: " + ourEval + " " + bestEval);
        streaker = 0, missedmate = true;
      }else if(Math.trunc(ourEval) !== ourEval){
        console.log("Player generated mate");
        generatedmate = true;
      }else if(ourEval > bestEval){
        console.log("Brilliant Move! " + ourEval + " " + bestEval);
        bonus = 200;
        setShowEffex("Brilliant Move ‼️ +200 eval, +2 streak");
        setbrilcounter(prev => prev + 1);
        disbrilcounter++;
        doublemessage = true;
        setCurrentStreak(prev => {
          const next = prev + 3;
          let fires = "";
          for (let i = 0; i < next; i++){
            fires += "🔥";
          }
          setStreakMsg("Current Streak: " + next + " " + fires);
          if (next > highestStreak){
            setHighestStreak(next);
            disHighestStreak+= 3;
          }
          return next;
        });
        streaker += 3;
      }else if (ourEval === bestEval){
        console.log("Best Move!");
        if (stake < 6) bonus = 25;
        setShowEffex("Best Move⭐ +" + bonus + " eval");
        setbmcounter(prev => prev + 1);
        disbmcounter++;
        doublemessage = true;
        setCurrentStreak(prev => {
          const next = prev + 1;
          let fires = "";
          for (let i = 0; i < next; i++){
            fires += "🔥";
          }
          setStreakMsg("Current Streak: " + next + " " + fires);
          if (next > highestStreak){
            setHighestStreak(next);
            disHighestStreak++; 
          }
          return next;
        });
        streaker++;
      }else if (ourEval - bestEval >= -30 || ourEval >= bestEval * 0.85 || ourEval * 0.85 >= bestEval){
        console.log("Excellent Move!");
        setCurrentStreak(prev => {
          const next = prev + 1;
          let fires = "";
          for (let i = 0; i < next; i++){
            fires += "🔥";
          }
          setStreakMsg("Current Streak: " + next + " " + fires);
          if (next > highestStreak){
            disHighestStreak++;
            setHighestStreak(next);
          }
          return next;
        });
        streaker++;
        if(stake >= 5) lostEval = ourEval - bestEval;
      }else{
        console.log("Bad Move!");
        setCurrentStreak(0);
        setStreakMsg("Current Streak: 0");
        console.log("Streak ended: " + ourEval + " " + bestEval);
        streaker = 0;
        if(stake >= 5) lostEval = ourEval - bestEval;
      }
      let thisaccuracy = Math.round((100 * Math.exp((ourEval - bestEval) / 200)) * 10);
      if(missedmate){
        thisaccuracy = 0;
      }else if(thisaccuracy > 1100){
        thisaccuracy = 1100;
      }
      if (thisaccuracy > 1000){
        setBColors(prev => [...prev, "rgb(0, 251, 255)"]);
      }else if (thisaccuracy === 1000){
        setBColors(prev => [...prev, "rgb(0, 255, 55)"]);
      }else if (thisaccuracy > 850){
        setBColors(prev => [...prev, "rgb(0, 137, 7)"]);
      }else if (thisaccuracy > 600){
        setBColors(prev => [...prev, "rgb(255, 174, 0)"]);
      }else{
        setBColors(prev => [...prev, "rgb(255, 0, 0)"]);
      }
      displayAccuracy = Math.round(((accuracy * (movesplayed) + thisaccuracy) / (movesplayed + 1)));
      if (movesplayed !== 0){
        setAccuracy(displayAccuracy);
      }else{
        setAccuracy(thisaccuracy);
      }
      console.log("Accuracy " + accuracy + " this: " + thisaccuracy + " Moves: " + movesplayed);
      if(thisaccuracy >= 1000 && playerMove === "h4" && !userProgress.unlocked_achievements?.includes("H4!!!")){
        setShowPopup("Achievement unlocked! " + "H4!!!");
        stopPopup();
        const { data, error } = await supabase
          .rpc('unlock_achievement', { 
            p_user_id: user!.id, 
            p_achievement_name: "H4!!!"
          });
        if(error){
          console.log(data + " " + error);
        }
      }else if(thisaccuracy >= 1000 && playerMove === "g6" && !userProgress.unlocked_achievements?.includes("Like a G6")){
        setShowPopup("Achievement unlocked! " + "Like a G6");
        stopPopup();
        const { data, error } = await supabase
          .rpc('unlock_achievement', { 
            p_user_id: user!.id, 
            p_achievement_name: "Like a G6"
          });
        if(error){
          console.log(data + " " + error);
        }
      }
      if(streaker >= 7 && !userProgress.unlocked_achievements?.includes("Lucky 7")){
        setShowPopup("Achievement unlocked! " + "Lucky 7");
        stopPopup();
        const { data, error } = await supabase
          .rpc('unlock_achievement', { 
            p_user_id: user!.id, 
            p_achievement_name: "Lucky 7"
          });
        if(error){
          console.log(data + " " + error);
        }
      }
      if(thisaccuracy < 1000 && !userProgress.unlocked_achievements?.includes("Pardon my French")){
        tryFenGame.load(fenBeforeMove);
        try{
          if(tryFenGame.move({from: playerzMove.substring(0, 2), to: playerzMove.substring(2, 4), promotion: 'q'}).isEnPassant() === true){
            setShowPopup("Achievement unlocked! " + "Pardon my French");
            stopPopup();
            const { data, error } = await supabase
              .rpc('unlock_achievement', { 
                p_user_id: user!.id, 
                p_achievement_name: "Pardon my French"
              });
            if(error){
              console.log(data + " " + error);
            }
          }
        }catch{
          console.log("achievement error");
        }
      }
      console.log("starting valuemove");
      const chezzGame = new Chess(fenBeforeMove);
      console.log("starting valuemove 1a");
      const startPiece = chezzGame.get(playerzMove.substring(2, 4) as Square);
      const startValue = startPiece ? PIECE_VALUES[startPiece.type] : 0;
      chezzGame.move({from: playerzMove.substring(0, 2) as Square, to: playerzMove.substring(2, 4) as Square, promotion: 'q'});
      const tgtSquare = playerzMove.substring(2, 4) as Square;
      console.log("starting valuemove 1b");
      const attackers = chezzGame.attackers(tgtSquare, chezzGame.turn() === "w" ? "w" : "b");
      console.log("starting valuemove 1c");
      const defenders = chezzGame.attackers(tgtSquare, chezzGame.turn() === "w" ? "b" : "w");
      console.log("starting valuemove 2");
      const attackerValues = attackers.map(a => {
        const piece = chezzGame.get(a);
        return piece ? PIECE_VALUES[piece.type] : 0;
      });
      console.log("starting valuemove 2b");
      const defenderValues = defenders.map(d => {
        const piece = chezzGame.get(d);
        return piece ? PIECE_VALUES[piece.type] : 0;
      });
      //also need to order attackervalues from least to most
      attackerValues.sort((a, b) => a - b);
      defenderValues.sort((a, b) => a - b);
      const moverPiece = chezzGame.get(playerzMove.substring(2,4) as Square);
      const moverValue = moverPiece ? PIECE_VALUES[moverPiece.type] : 0;
      console.log("starting valuemove final " + attackerValues + " | " + defenderValues);
      const value = await valueMove(attackerValues, defenderValues, startValue, moverValue);
      console.log(attackerValues + " | " + defenderValues + " startvalue: " + startValue + " valueMove: " + value);
      if(value < 0 && thisaccuracy >= 1000 && !userProgress.unlocked_achievements?.includes("THE ROOOOOK!!!")){
        setShowPopup("Achievement unlocked! " + "THE ROOOOOK!!!");
        stopPopup();
        const { data, error } = await supabase
          .rpc('unlock_achievement', { 
            p_user_id: user!.id, 
            p_achievement_name: "THE ROOOOOK!!!"
          });
        if(error){
          console.log(data + " " + error);
        }
      }
      const bonuses: Record<number, number> = { 1: 25, 2: 50, 3: 80, 4: 125, 5: 200, 6: 300};
      let streakbonus = streaker >= 7 ? 500 : (bonuses[streaker] ?? 0);
      if (stake >= 4 && thisaccuracy < 1000) streakbonus = 0;
      if (stake >= 7 && streakbonus > 100) streakbonus = 100;
      let msg = "";
      for (let i = 0; i < streaker; i++){
        msg += "🔥";
      }
      if(streaker > 0){
        if(doublemessage){
          stopEffex(msg + " +" + streakbonus + " eval");
        }else{
          setShowEffex(msg + " +" + streakbonus + " eval");
          stopEffex();
        }
      }
      if(missedmate){
        evalA = stake >= 5 ? (ourOldEval - 450 + dif) : (ourOldEval - 300 + dif);
      }else{
        evalA = (ourOldEval - bestEval + ourEval + bonus + streakbonus + dif);
      }
      if (lostEval != 0) evalA += (Math.trunc(lostEval / 2));
      console.log("EvalA: " + evalA + " ourOldEval: " + ourOldEval + " BestEval: " + bestEval + " OurEval: " + ourEval + " Bonus: " + bonus + " StreakBonus: " + streakbonus + " Dif: " + dif);
      setEvalHistory(prev => [...prev, evalA]);
      let mate = null;
      if(generatedmate){
        console.log("finding generated mate line");
        mate = await workerA.getBestLine(chessGame.fen(), 30).then(r => { console.log("chooseFen generatedmate done", r); return r.mate; });
      }
      if (mate !== null){
        console.log("mate not null");
        console.log("finding generated mate line again?");
        const pv = await workerB.getBestLine(chessGame.fen(), 30).then(r => { console.log("chooseFen generatedmate done", r); return r.pv; });
        for (let i = 0; i < Math.abs(mate) * 2; i++){
          if (chessGame.isGameOver() === false){
            setBigChessPosition(chessGame.fen());
            await new Promise(resolve => setTimeout(resolve, 500));
            const move = pv?.split(" ")?.[i];
            try{
              chessGame.move({from: move?.substring(0, 2) as Square, to: move?.substring(2, 4) as Square, promotion: 'q'});
            }catch(error){
              console.log("huh" + error);
            }
            flushSync(() => {
              setBigChessPosition(chessGame.fen());
            });
            await new Promise(resolve => setTimeout(resolve, 1000));
          }
        }
        const dec = Math.round((ourEval * 10) % 10);
        console.log("DEC " + dec);
        if (ourEval > 0 && dec !== 8){
          triggerEnd("You win! Final result: " + (mate > 0 ? "You mate in " + mate : "You mate in " + (-mate)) + " Final stats: " + "Accuracy: " + displayAccuracy/10 + ", Moves played: " + (movesplayed + 1) + ", Highest Streak: " + (highestStreak) + ", Brilliant Moves Played: " + (disbrilcounter) + ", Best Moves Played: " + (disbmcounter) + ", Starting Eval: " + startingEval, displayAccuracy/10, "Win", gameOpening);
        }else{
          triggerEnd("Game over! Final result: " + (mate > 0 ? "You are mated in " + mate : "You are mated in " + (-mate)) + " Final stats: " + "Accuracy: " + displayAccuracy/10 + ", Moves played: " + (movesplayed + 1) + ", Highest Streak: " + (highestStreak) + ", Brilliant Moves Played: " + (disbrilcounter) + ", Best Moves Played: " + (disbmcounter)  + ", Starting Eval: " + startingEval, displayAccuracy/10, "Loss", gameOpening);
        }
        return;
      }else if (ourMate !== ""){
        const ourMateMoves = ourMate.split(" ");
        for (let i = 0; i < ourMateMoves.length + 5; i++){
          if (chessGame.isGameOver() === false){
            setBigChessPosition(chessGame.fen());
            await new Promise(resolve => setTimeout(resolve, 500));
            const move = ourMateMoves?.[i];
            chessGame.move({from: move?.substring(0, 2) as Square, to: move?.substring(2, 4) as Square, promotion: 'q'});
            flushSync(() => {
              setBigChessPosition(chessGame.fen());
            });
            await new Promise(resolve => setTimeout(resolve, 1000));
          }
        }
        if (evalA > 0){
          triggerEnd("You win! Final result: " + (ourEval > 0 ? "You mate in " + ourMateMoves.length : "You mate in " + (-ourMateMoves.length)) + " Final stats: " + "Accuracy: " + displayAccuracy/10 + ", Moves played: " + (movesplayed + 1) + ", Highest Streak: " + (highestStreak) + ", Brilliant Moves Played: " + (disbrilcounter) + ", Best Moves Played: " + (disbmcounter) + ", Starting Eval: " + startingEval, displayAccuracy/10, "Win", gameOpening);
        }else{
          triggerEnd("Game over! Final result: " + (ourEval > 0 ? "You are mated in " + ourMateMoves.length : "You are mated in " + (-ourMateMoves.length)) + " Final stats: " + "Accuracy: " + displayAccuracy/10 + ", Moves played: " + (movesplayed + 1) + ", Highest Streak: " + (highestStreak) + ", Brilliant Moves Played: " + (disbrilcounter) + ", Best Moves Played: " + (disbmcounter)  + ", Starting Eval: " + startingEval, displayAccuracy/10, "Loss", gameOpening);
        }
        return;
      }else if (stockMate !== ""){
        console.log("player failed to find mate");
        if(ourEval > 800){
          //fix
        }//vivian is the best
      }
    }
    
    let posType = "choose random";
    const openingMaxPly = await getOpeningMaxPly(gameOpening);
    
    function getActiveLines(opening: string): string[] {
      let allLines = getOpeningLines(opening);
      const eligible = selectedLines.length > 0
        ? allLines.filter(l => selectedLines.includes(l.key))
        : allLines.filter(l => !(openingMaxPly < l.plyLength)); // default: all unlocked lines
      return eligible.map(l => l.line);
    }
    function getActiveLineLabels(opening: string): string[] {
      const allLines = getOpeningLines(opening);
      const eligible = selectedLines.length > 0
        ? allLines.filter(l => selectedLines.includes(l.key))
        : allLines.filter(l => !(openingMaxPly < l.plyLength && l.key !== "base_line" && l.key !== "main_line"))
      return eligible.map(l => l.label);
    }
    function getActiveLineKeys(opening: string): string[] {
      const allLines = getOpeningLines(opening);
      const eligible = selectedLines.length > 0
        ? allLines.filter(l => selectedLines.includes(l.key))
        : allLines.filter(l => !(openingMaxPly < l.plyLength && l.key !== "base_line" && l.key !== "main_line"))
      return eligible.map(l => l.key);
    }
    function sanToUciMultiple(sanMoves: string[]): string[] {
      const openingMover = new Chess();
      let ucis = [];
      for (let i = 0; i < sanMoves.length; i++){
        try {
          const moveData = openingMover.move(sanMoves[i]);
          ucis.push(`${moveData.from}${moveData.to}${moveData.promotion || ''}`);
        } catch {
        }
      }
      return ucis;
    }

    function getLineUCIs(line: string): string[] {
      const lineMovesSAN = line.split(" ");
      //console.log ("lineMovesSAN: " + lineMovesSAN);
      const lineMovesUCI = lineMovesSAN.filter(m => {
        if (/^[1-9]/.test(m)) return false;
        return m;
      });
      //console.log ("lineMovesSAN filtered: " + lineMovesUCI);
      const lineMovesUCI2 = sanToUciMultiple(lineMovesUCI);
      //console.log ("lineMovesUCI: " + lineMovesUCI2);
      return lineMovesUCI2
    }
    const lines = getActiveLines(gameOpening);
    const lineLabels = getActiveLineLabels(gameOpening);
    const lineKeys = getActiveLineKeys(gameOpening);
    let fen = "";
    let randFens: string[] = [];
    let daLineUcis: string[] = [];
    let daRandLineLabel = "";
    let daRandLineKey = "";
    //console.log("LINES: " + lines);
    let sourceLineKey = "";
    if(selectedLines.length > 0){
      const randN = Math.floor(Math.random() * lines.length)
      const randLine = lines[randN];
      const randLineLabel = lineLabels[randN];
      daRandLineLabel = randLineLabel;
      daRandLineKey = lineKeys[randN];
      console.log("line: " + randLineLabel);
      if(Math.random() < 0.35 && streak35Count < 1){
        setStreak35Count(streak35Count + 1);
        console.log("35%");
        const randChess = new Chess();
        const lineUCIs = getLineUCIs(randLine);
        daLineUcis = lineUCIs;
        for(let i = 0; i < lineUCIs.length; i++){
          randFens.push(randChess.fen());
          //console.log("loading move: " + lineUCIs[i]);
          randChess.move({from: lineUCIs[i].substring(0, 2), to: lineUCIs[i].substring(2, 4), promotion: 'q'});
        }
        //console.log("randchess fen: " + randChess.fen());
        fen = randChess.fen();
        let openingMinPly = 4;
        if(userProgress.openings_level_2?.includes(gameOpening)){
          openingMinPly = 7;
        }else if(userProgress.openings_level_3?.includes(gameOpening)){
          openingMinPly = 10;
        }else if(userProgress.openings_level_4?.includes(gameOpening)){
          openingMinPly = 20;
        }
        if(randFens.length > openingMinPly){
          console.log("defaulting to choose random: " + randFens.length + " " + openingMinPly + " " + lineUCIs);
          posType = "choose random";
        }else{
          if (randLineLabel.startsWith("Challenge")){
            posType = "challenge line";
            //setShowEffex("CHALLENGE MOVE!");
            //nextEffex("CHALLENGE MOVE!");
            setIsChallenge(daRandLineKey);
            console.log("daRandLineLabel: " + daRandLineLabel);
          }else{
            let challengeChance = (openingMinPly - lineUCIs.length - 1)/openingMinPly;
            console.log("Chance for challenge move: " + challengeChance + " " + openingMinPly + " " + lineUCIs.length);
            if(challengeChance > 0.2) challengeChance = 0.2;

            if(Math.random() < challengeChance && randLineLabel !== "Base Line"){
              posType = "new challenge line";
              //setShowEffex("CHALLENGE MOVE!");
              //nextEffex("CHALLENGE MOVE!");
              sourceLineKey = randLineLabel;
            }else{
              posType = "random line position";
              //setShowEffex(daRandLineLabel);
              //nextEffex(daRandLineLabel);
            }
          }
        }
      }else{
        console.log("65%");
        setStreak35Count(0);
      }
    }

    console.log(posType);
    
    let newFenny = "";

    if(posType === "choose random"){
      setReqMove("none");
      setIsChallenge("");
      let attempts = 0;
      const MAX_ATTEMPTS = 400;
      while (attempts < MAX_ATTEMPTS) {
        let newFens = fens[Math.floor(Math.random() * fens.length)];
        let score = 0;
        if(stake >= 3) {
          [score] = await predictCPL(newFens, 8, true, -91, -41, 10, -80, -40);
          console.log("SCORE: " + score);
          while(score < 20){
            console.log(stake + " STAKE");
            newFens = fens[Math.floor(Math.random() * fens.length)];
            [score] = await predictCPL(newFens, 8, true, -91, -41, 10, -80, -40);
            console.log("SCORE: " + score);
          }
        }
        while(bPosHistory.includes(newFens) === true || bigChessPosition === newFens){
          console.log("skipping duplicate fen" + newFens);
          if(bigChessPosition === newFens){
            console.log("skipping REPEAT fen" + newFens);
          }
          newFens = fens[Math.floor(Math.random() * fens.length)];
        }
        console.log(bPosHistory + " | " + bigChessPosition + " | " + newFens);
        let evalB = await workerC.getEval(newFens, 10);
        let daMate = "";
        let highRes = false;
        if(Math.abs(evalB) > 1000 && Math.abs(evalA) > 300 && Math.abs(evalA) > Math.abs(evalB) * 0.5){
          const [daEvalB, daDaMate] = await resolveEval(newFens, 16, evalB);
          evalB = daEvalB
          daMate = daDaMate;
          highRes = true;
        }
        if(evalB !== Math.trunc(evalB)){
          console.log("MATE DETECTED");
          if((evalA > evalB && evalB > 0 && (Math.abs(evalB * 10) % 10 === 1) && (stake < 8 || evalA >= 600)) || (evalA < evalB && evalB < 0 && (Math.abs(evalB * 10) % 10 === 1))){
            console.log("MATE SUCCESSFUL");
            const newevalB = evalB;
            setBigChessPosition(newFens);
            chessGame.load(newFens);
            highlightKingSquare(chessGame, "big");
            const difference = evalA - newevalB;
            setOldEval(newevalB);
            setDif(difference);
            console.log("Success 1! Mate found " + evalA + " " + evalB + " " + newevalB + " " + difference);
            setBPosHistory(prev => [...prev, newFens]);
            shortAlerts(newFens, "");
            return;
          }else if((Math.abs(evalA) > Math.abs(evalB) && evalB < 0 && (Math.abs((evalB * 10) % 10) === 1) && (stake < 8 || Math.abs(evalA) >= 600)) || (Math.abs(evalA) > Math.abs(evalB) && evalB > 0 && (Math.abs(evalB * 10) % 10 === 1))){
            //above line can be simplified
            console.log("SWAPMATE DETECTED" + newFens);
            if(daMate === ""){
              console.log("regetting swapmate");
              daMate = (await workerC.getBestLine(newFens, 26)).pv;
            }
            const matePV = daMate?.split(" ");
            const swapMove = matePV[0];
            chessGame.load(newFens);
            try{
              chessGame.move({from: swapMove.substring(0, 2), to: swapMove.substring(2, 4), promotion: 'q'});
              console.log("swapmate successful?" + evalA + " " + evalB);
            }catch{
              console.log("invalid move in mateSwapFen" + swapMove);
            }
            setBigChessPosition(chessGame.fen());
            highlightKingSquare(chessGame, "big");
            const difference = evalA - evalB;
            setOldEval(evalB);
            setDif(difference);
            setBPosHistory(prev => [...prev, chessGame.fen()]);
            shortAlerts(chessGame.fen(), "");
            return;
          }
        }
        if (Math.abs(evalA) < 50){
          if ((evalA - evalB <= 30) && (evalA - evalB >= -30)){
            setBigChessPosition(newFens);
            chessGame.load(newFens);
            highlightKingSquare(chessGame, "big");
            let newevalB = await workerD.getEval(newFens, 18);
            const difference = evalA - newevalB;
            setOldEval(newevalB);
            setDif(difference);
            console.log("Success 1! Elo Within 30 " + evalA + " " + evalB + " " + newevalB + " " + difference);
            setBPosHistory(prev => [...prev, newFens]);
            shortAlerts(newFens, "");
            return;
          }
        }else if (((evalA < evalB / 0.6) && (evalA > evalB * 0.6) && (evalA >= 0)) || ((evalA > evalB / 0.6) && (evalA < evalB * 0.6) && (evalA <= 0))){
          let newevalB = evalB;
          let deepMate = true;
          if(highRes === true){
            
          }else{
            newevalB = await workerC.getEval(newFens, 18);
            deepMate = false;
            if(Math.abs(newevalB) > 1000 && Math.abs(evalA) > 300 && Math.abs(evalA) > Math.abs(newevalB) * 0.5){
              const [daNewEvalB] = await resolveEval(newFens, 16, newevalB);
              newevalB = daNewEvalB;
              deepMate = true;
            }
          }
          if (((evalA < newevalB / 0.5) && (evalA > newevalB * 0.5) && (evalA >= 0)) || ((evalA > newevalB / 0.5) && (evalA < newevalB * 0.5) && (evalA <= 0))){
            if(!(Math.abs(newevalB) * 10 % 10 === 1 && deepMate === false)){
              setBigChessPosition(newFens);
              chessGame.load(newFens);
              highlightKingSquare(chessGame, "big");
              setOldEval(newevalB);
              const difference = evalA - newevalB;
              setDif(difference);
              console.log("Success 2! Elo within division range" + evalA + " " + evalB + " " + newevalB + " " + difference);
              setBPosHistory(prev => [...prev, newFens]);
              shortAlerts(newFens, "");
              return;
            }else{
              console.log("IGNORING MATE");
            }
          }else{
            console.log("Inaccuracy error");
          }
        }else if (((Math.abs(evalA) < Math.abs(evalB) / 0.75) && (Math.abs(evalA) > Math.abs(evalB) * 0.75)) || ((Math.abs(evalA) > Math.abs(evalB) / 0.75) && (Math.abs(evalA) < Math.abs(evalB) * 0.75))){
          const result4 = await workerC.getBestLine(newFens, 18);
          const pvswap = result4.pv;
          const swapMove = pvswap?.split(" ")?.[0];
          chessGame.load(newFens);
          try{
            chessGame.move({from: swapMove.substring(0, 2), to: swapMove.substring(2, 4), promotion: 'q'});
          }catch{
            console.log("invalid move in swapFen");
          }
          let newevalB = evalB;
          let deepMate = true;
          if(highRes === true){
            
          }else{
            newevalB = await workerB.getEval(chessGame.fen(), 18);
            deepMate = false;
            if(Math.abs(newevalB) > 1000 && Math.abs(evalA) > 300 && Math.abs(evalA) > Math.abs(newevalB) * 0.5){
              const [daNewEvalB] = await resolveEval(chessGame.fen(), 16, newevalB);
              newevalB = daNewEvalB;
              deepMate = true;
            }
          }
          if (((evalA < newevalB / 0.5) && (evalA > newevalB * 0.5) && (evalA >= 0)) || ((evalA > newevalB / 0.5) && (evalA < newevalB * 0.5) && (evalA <= 0))){
            if(!(Math.abs(newevalB) * 10 % 10 === 1 && deepMate === false)){
              if(bPosHistory.includes(chessGame.fen()) === true || bigChessPosition === newFens){
                console.log("skipping duplicate swap fen" + chessGame.fen());
                if(bigChessPosition === newFens){
                  console.log("skipping REPEAT swap fen" + chessGame.fen());
                }
              }else{
                setBigChessPosition(chessGame.fen());
                highlightKingSquare(chessGame, "big");
                setOldEval(newevalB);
                const difference = evalA - newevalB;
                setDif(difference);
                console.log("Success 3! Elo swapped" + evalA + " " + evalB + " " + newevalB + " " + difference);
                setBPosHistory(prev => [...prev, chessGame.fen()]);
                shortAlerts(chessGame.fen(), "");
                return;
              }
            }else{
              console.log("IGNORING SWAPMATE");
            }
          }else{
            console.log("Inaccuracy error on swap");
          };
        }
        console.log("Eval1: " + evalA + " Eval2: " + evalB);
        attempts++;
      }
      console.log("Failure");
      if(evalA > 0){
        triggerEnd("You win! Final stats: Accuracy: " + displayAccuracy/10 + ", Moves played: " + (movesplayed + 1) + ", Highest Streak: " + (highestStreak) + ", Brilliant Moves Played: " + (disbrilcounter) + ", Best Moves Played: " + (disbmcounter)  + ", Starting Eval: " + startingEval + ", Final Eval: " + evalA, displayAccuracy/10, "Win", gameOpening);
      }else{
        triggerEnd("Game over! Final stats: Accuracy: " + displayAccuracy/10 + ", Moves played: " + (movesplayed + 1) + ", Highest Streak: " + (highestStreak) + ", Brilliant Moves Played: " + (disbrilcounter) + ", Best Moves Played: " + (disbmcounter)  + ", Starting Eval: " + startingEval + ", Final Eval: " + evalA, displayAccuracy/10, "Loss", gameOpening);
      }
    }else if (posType === "challenge line"){
      setReqMove("none");
      newFenny = fen;
    //fix -- is this right?
    }else if (posType === "new challenge line"){
      setReqMove("none");
      const [newMoveUci, newFens] = await generateBranchMove(fen); 
      newFenny = newFens;
      console.log("newMoveUci: " + newMoveUci + " newFens: " + newFens + " sourceLineKey: " + sourceLineKey + " gameOpening: " + gameOpening);
      const newSourceLineKey = await createNewLineFromChallenge(gameOpening, daRandLineKey, newMoveUci, fen);
      setIsChallenge(newSourceLineKey);
      console.log("newSourceLineKey: " + newSourceLineKey);
    }else{//random line position
      let rand2N = 0;
      if(daRandLineKey === "base_line"){
        rand2N = Math.floor(Math.random() * randFens.length);
      }else{
        const pastFens = randFens;
        pastFens.splice(0, baseLineLengths[gameOpening]);
        const entryFens = [];
        for(let i = 0; i < pastFens.length; i++){
          const thisFen = pastFens[i];
          for(let j = -1; j < i; j++){
            entryFens.push(thisFen);
          }
        }
        const randN = Math.random();
        const randoFen = entryFens[Math.trunc(entryFens.length - ((randN ** 2) * entryFens.length))];
        rand2N = randFens.indexOf(randoFen);
        console.log("entryFens: " + entryFens);
        console.log("randN " + randN + " rand2N " + rand2N + " randFens " + randFens);
        console.log("selected " + randoFen + " with chance " + entryFens.length);
        console.log(daLineUcis);
      }     
      
      newFenny = randFens[rand2N];
      let daReqMove = "";
      if(daRandLineKey === "base_line"){ daReqMove = uciToSan(daLineUcis[rand2N],randFens[rand2N]);}
      else {daReqMove = uciToSan(daLineUcis[rand2N + baseLineLengths[gameOpening]],randFens[rand2N]);}
      setReqMove(daReqMove);
      setIsChallenge("");
    }
    if(posType === "random line position"){
      shortAlerts(newFenny, "Line: " + daRandLineLabel);
    }else if(posType === "challenge line" || "new challenge line"){
      shortAlerts(newFenny, "Challenge Move! Play a good move");
    }else{
      if(newFenny !== ""){
        shortAlerts(newFenny, "");
      }
    }
    
    if(posType !== "choose random"){
      setBigChessPosition(newFenny);
      chessGame.load(newFenny);
      highlightKingSquare(chessGame, "big");
      let newevalB = await workerD.getEval(newFenny, 18);//fix --is this line and below needed?
      if(Math.abs(newevalB) > 1000 && Math.abs(evalA) > 300 && Math.abs(evalA) > Math.abs(newevalB) * 0.5){
        const [daNewEvalB] = await resolveEval(newFenny, 16, newevalB);
        newevalB = daNewEvalB;
      }
      const difference = evalA - newevalB;
      setOldEval(newevalB);
      setDif(difference);
      setBPosHistory(prev => [...prev, newFenny]);
    }
  }

  function shortAlerts(fen: string, line: string | null){
    const alerts: string[] = [];
    if(line) alerts.push(line);
    const enPassantSquare = fen.split(" ")[3];
    const castlingRights = fen.split(" ")[2];
    if(enPassantSquare !== "-"){
      alerts.push("En passant square: " + enPassantSquare);
    }
    const alertsGame = new Chess(fen);
    const board = alertsGame.board();
    let e1e8: boolean[] = [false, false, false, false, false, false];//white king on e1, black king on e8, white rooks on a1 + h1, black rooks on a8 + h8
    for (let rank = 0; rank < 8; rank++) {
      for (let file = 0; file < 8; file++) {
        const piece = board[rank][file];
        if (!piece) continue;
        if(piece.type === "r"){
          if(rank === 7 && piece.color === "w"){
            if(file === 0){
              e1e8[2] = true;
            }else if(file === 7){
              e1e8[3] = true;
            }
          }else if(rank === 0 && piece.color === "b"){
            if(file === 0){
              e1e8[4] = true;
            }else if(file === 7){
              e1e8[5] = true;
            }
          }
          continue;
        }else if(piece.type === "k"){
          if(file === 4){
            if(piece.color === "w" && rank === 7){
              e1e8[0] = true;
            }else if(piece.color === "b" && rank === 0){
              e1e8[1] = true;
            }
          }
          continue;
        }
      }
    }
    console.log(e1e8);
    if(e1e8[0] === true){
      if((e1e8[2] && !castlingRights.includes("Q")) || (e1e8[3] && !castlingRights.includes("K"))){
        alerts.push("Castling rights: " + castlingRights);
      }
    }
    if(e1e8[1] === true && !alerts.includes(castlingRights)){
      if((e1e8[4] && !castlingRights.includes("q")) || (e1e8[5] && !castlingRights.includes("k"))){
        alerts.push("Castling rights: " + castlingRights);
      }
    }

    const formatted = alerts.join("\n");
    setDisplayAlerts(formatted);
  }

  async function getPosNearEval(evalA: number, fens: string[], maxAttempts: number, stake3: boolean, dealWithMate: boolean, type: string) : Promise<boolean> {
    const chessGame = chessGameRef.current;
    if (!chessGame) {
      console.log("no chessgame"); 
      return false;
    }
    let attempts = 0;
    let newFens = "";
    let newevalB = 10000;
    while (attempts < maxAttempts) {
      newFens = fens[Math.floor(Math.random() * fens.length)];
      let score = 0;
      if (stake3) {
        [score] = await predictCPL(newFens, 8, true, -91, -41, 10, -80, -40);
        console.log("SCORE: " + score);
        while(score < 20){
          attempts++;
          console.log(stake + " STAKE");
          newFens = fens[Math.floor(Math.random() * fens.length)];
          [score] = await predictCPL(newFens, 8, true, -91, -41, 10, -80, -40);
          console.log("SCORE: " + score);
        }
      }
      while(bPosHistory.includes(newFens) === true || bigChessPosition === newFens){
        console.log("skipping duplicate fen" + newFens);
        if(bigChessPosition === newFens){
          console.log("skipping REPEAT fen" + newFens);
        }
        newFens = fens[Math.floor(Math.random() * fens.length)];
      }
      console.log(bPosHistory + " | " + bigChessPosition + " | " + newFens);
      let evalB = await workerC.getEval(newFens, 10);
      let daMate = "";
      let highRes = false;
      if(Math.abs(evalB) > 1000 && Math.abs(evalA) > 300 && Math.abs(evalA) > Math.abs(evalB) * 0.5){
        const [daEvalB, daDaMate] = await resolveEval(newFens, 16, evalB);
        evalB = daEvalB
        daMate = daDaMate;
        highRes = true;
      }
      if(evalB !== Math.trunc(evalB) && dealWithMate){
        console.log("MATE DETECTED");
        if((evalA > evalB && evalB > 0 && (Math.abs(evalB * 10) % 10 === 1) && (stake < 8 || evalA >= 600)) || (evalA < evalB && evalB < 0 && (Math.abs(evalB * 10) % 10 === 1))){
          console.log("MATE SUCCESSFUL");
          const newevalB = evalB;
          setBigChessPosition(newFens);
          chessGame.load(newFens);
          highlightKingSquare(chessGame, "big");
          const difference = evalA - newevalB;
          setOldEval(newevalB);
          setDif(difference);
          console.log("Success 1! Mate found " + evalA + " " + evalB + " " + newevalB + " " + difference);
          setBPosHistory(prev => [...prev, newFens]);
          shortAlerts(newFens, "");
          return true;
        }else if((Math.abs(evalA) > Math.abs(evalB) && evalB < 0 && (Math.abs((evalB * 10) % 10) === 1) && (stake < 8 || Math.abs(evalA) >= 600)) || (Math.abs(evalA) > Math.abs(evalB) && evalB > 0 && (Math.abs(evalB * 10) % 10 === 1))){
          //above line can be simplified
          console.log("SWAPMATE DETECTED" + newFens);
          if(daMate === ""){
            console.log("regetting swapmate");
            daMate = (await workerC.getBestLine(newFens, 26)).pv;
          }
          const matePV = daMate?.split(" ");
          const swapMove = matePV[0];
          chessGame.load(newFens);
          try{
            chessGame.move({from: swapMove.substring(0, 2), to: swapMove.substring(2, 4), promotion: 'q'});
            console.log("swapmate successful?" + evalA + " " + evalB);
          }catch{
            console.log("invalid move in mateSwapFen" + swapMove);
          }
          setBigChessPosition(chessGame.fen());
          highlightKingSquare(chessGame, "big");
          const difference = evalA - evalB;
          setOldEval(evalB);
          setDif(difference);
          setBPosHistory(prev => [...prev, chessGame.fen()]);
          shortAlerts(chessGame.fen(), "");
          return true;
        }
      }
      if (Math.abs(evalA) < 50){
        if ((evalA - evalB <= 30) && (evalA - evalB >= -30)){
          newevalB = await workerD.getEval(newFens, 18); 
          console.log("Success 1! Elo Within 30 " + evalA + " " + evalB + " " + newevalB + " difference");
          break;
        }
      }else if (((evalA < evalB / 0.6) && (evalA > evalB * 0.6) && (evalA >= 0)) || ((evalA > evalB / 0.6) && (evalA < evalB * 0.6) && (evalA <= 0))){
        newevalB = evalB;
        let deepMate = true;
        if(highRes === true){
          // fix what does this do
        }else{
          newevalB = await workerC.getEval(newFens, 18);
          deepMate = false;
          if(Math.abs(newevalB) > 1000 && Math.abs(evalA) > 300 && Math.abs(evalA) > Math.abs(newevalB) * 0.5){
            const [daNewEvalB] = await resolveEval(newFens, 16, newevalB);
            newevalB = daNewEvalB;
            deepMate = true;
          }
        }
        if (((evalA < newevalB / 0.5) && (evalA > newevalB * 0.5) && (evalA >= 0)) || ((evalA > newevalB / 0.5) && (evalA < newevalB * 0.5) && (evalA <= 0))){
          if(!(Math.abs(newevalB) * 10 % 10 === 1 && deepMate === false)){
            console.log("Success 2! Elo within division range" + evalA + " " + evalB + " " + newevalB + " difference");
            break;
          }else{
            console.log("IGNORING MATE");
          }
        }else{
          console.log("Inaccuracy error");
        }
      }else if (((Math.abs(evalA) < Math.abs(evalB) / 0.75) && (Math.abs(evalA) > Math.abs(evalB) * 0.75)) || ((Math.abs(evalA) > Math.abs(evalB) / 0.75) && (Math.abs(evalA) < Math.abs(evalB) * 0.75))){
        const result4 = await workerC.getBestLine(newFens, 18);
        const pvswap = result4.pv;
        const swapMove = pvswap?.split(" ")?.[0];
        chessGame.load(newFens);
        try{
          chessGame.move({from: swapMove.substring(0, 2), to: swapMove.substring(2, 4), promotion: 'q'});
        }catch{
          console.log("invalid move in swapFen");
        }
        newevalB = evalB;
        let deepMate = true;
        if(highRes === true){
          
        }else{
          newevalB = await workerB.getEval(chessGame.fen(), 18);
          deepMate = false;
          if(Math.abs(newevalB) > 1000 && Math.abs(evalA) > 300 && Math.abs(evalA) > Math.abs(newevalB) * 0.5){
            const [daNewEvalB] = await resolveEval(chessGame.fen(), 16, newevalB);
            newevalB = daNewEvalB;
            deepMate = true;
          }
        }
        if (((evalA < newevalB / 0.5) && (evalA > newevalB * 0.5) && (evalA >= 0)) || ((evalA > newevalB / 0.5) && (evalA < newevalB * 0.5) && (evalA <= 0))){
          if(!(Math.abs(newevalB) * 10 % 10 === 1 && deepMate === false)){
            if(bPosHistory.includes(chessGame.fen()) === true || bigChessPosition === newFens){
              console.log("skipping duplicate swap fen" + chessGame.fen());
              if(bigChessPosition === newFens){
                console.log("skipping REPEAT swap fen" + chessGame.fen());
              }
            }else{
              console.log("Success 3! Elo swapped" + evalA + " " + evalB + " " + newevalB + " difference");
              break;
            }
          }else{
            console.log("IGNORING SWAPMATE");
          }
        }else{
          console.log("Inaccuracy error on swap");
        };
      }
      console.log("Eval1: " + evalA + " Eval2: " + evalB);
      attempts++;
    }
    if (attempts == maxAttempts) {
      console.log("Failure");
      /*if(evalA > 0){
        triggerEnd("You win! Final stats: Accuracy: " + displayAccuracy/10 + ", Moves played: " + (movesplayed + 1) + ", Highest Streak: " + (highestStreak) + ", Brilliant Moves Played: " + (disbrilcounter) + ", Best Moves Played: " + (disbmcounter)  + ", Starting Eval: " + startingEval + ", Final Eval: " + evalA, displayAccuracy/10, "Win", gameOpening);
      }else{
        triggerEnd("Game over! Final stats: Accuracy: " + displayAccuracy/10 + ", Moves played: " + (movesplayed + 1) + ", Highest Streak: " + (highestStreak) + ", Brilliant Moves Played: " + (disbrilcounter) + ", Best Moves Played: " + (disbmcounter)  + ", Starting Eval: " + startingEval + ", Final Eval: " + evalA, displayAccuracy/10, "Loss", gameOpening);
      }*/
      return false;
    } else {
      if (type != "VC") {
        setBigChessPosition(newFens);
        chessGame.load(newFens);
        highlightKingSquare(chessGame, "big");
        setOldEval(newevalB);
        const difference = evalA - newevalB;
        setDif(difference);
        setBPosHistory(prev => [...prev, newFens]);
        shortAlerts(newFens, "");
      }
      return true;
    }
  }

  function getMoveOptions(square: Square, chessInstance: Chess = chessGameRef.current as Chess) {
    const chess = chessInstance;
    if (!chess) return;
    const moves = chess.moves({
      square,
      verbose: true
    });
    if (moves.length === 0) {
      if (screen === "daily") {
        setDailySquares({});
      } else if (screen === "beginner"){
        setBeginSquares({});
      } else if (screen === "versusHP"){
        setHPSquares({});
      } else if (screen === "versusC"){
        setVCSquares({});
      } else {
        setOptionSquares({});
      }
      return false;
    }
    const newSquares: Record<string, React.CSSProperties> = {};

    for (const move of moves) {
      newSquares[move.to] = {
        background: chess.get(move.to) && chess.get(move.to)?.color !== chess.get(square)?.color?'radial-gradient(circle, rgba(0,0,0,.1) 85%, transparent 85%)'
        :'radial-gradient(circle, rgba(0,0,0,.1)25%, transparent 25%)',
        borderRadius:'50%'
      }
    }
    newSquares[square] = {
      background: 'rgba(255, 255, 0, 0.4)'
    };
    if (screen === "daily") {
      setDailySquares(newSquares);
    } else if (screen === "beginner") {
      setBeginSquares(newSquares);
    } else if (screen === "versusHP") {
      setHPSquares(newSquares);
    } else if (screen === "versusC") {
      setVCSquares(newSquares);
    } else {
      setOptionSquares(newSquares);
    }
    return true;
  }
  /*function sanToUci(sanMove: string): string {
    const openingMover = new Chess();
    try {
      const moveData = openingMover.move(sanMove);
      if (!moveData) return "";
      return `${moveData.from}${moveData.to}${moveData.promotion || ''}`;
    } catch {
      return "";
    }
  }*/
  const openingFensCache = useRef<Record<string, string[]>>({});
  async function getFENsForOpening(opening: string, limit = 469): Promise<string[]> {
    // Return from cache if already loaded
    if (openingFensCache.current[opening]) {
      console.log("idk what this does either");
      return openingFensCache.current[opening].slice(0, limit);
    }
    const filename = opening.toLowerCase().replace(/[^a-z0-9]/g, "_");
    const base = import.meta.env.BASE_URL;
    console.log("Fetching:", `/opening-fens/${filename}.json`);
    try{
      const res = await fetch(`${base}opening-fens/${filename}.json`);
      if (!res.ok) throw new Error("Not found");
      const fens: string[] = await res.json();
      openingFensCache.current[opening] = fens;
      const sendFens: string[] = [];
      while (sendFens.length < limit){
        sendFens.push(fens[Math.trunc(Math.random() * fens.length)]);
      }
      console.log(sendFens.length + " generated from total " + fens.length);
      return sendFens;
    }catch{
      console.warn(`No fens found for ${opening}, falling back to None`);
      if (openingFensCache.current["None"]) {
        console.log("idk what this does");
        return openingFensCache.current["None"].slice(0, limit);
      }
      const sendFens: string[] = [];
      while (sendFens.length < limit){
        let randOpening = openings[Math.trunc(2 + (Math.random() * (openings.length - 2)))];
        if(randOpening === "Scotch") randOpening = openings[Math.trunc(2 + (Math.random() * (openings.length - 2)))];
        const filename = randOpening.toLowerCase().replace(/[^a-z0-9]/g, "_");
        console.log(randOpening);
        const res = await fetch(`${base}opening-fens/${filename}.json`);
        if (!res.ok) throw new Error("Not found");
        const fens: string[] = await res.json();
        const startN = Math.trunc(Math.random() * fens.length);
        for(let i = startN; i < startN + 50 && i < fens.length; i++){
          sendFens.push(fens[i]);
        }
      }
      console.log(sendFens.length + " fens found for None");
      return sendFens;
    }
  }

  /*const openingMovesCache = useRef<Record<string, string[]>>({});
  async function getMovesForOpening(opening: string, limit = 469): Promise<string[]> {
    // Return from cache if already loaded
    if (openingMovesCache.current[opening]) {
      return openingMovesCache.current[opening].slice(0, limit);
    }

    const filename = opening.toLowerCase().replace(/[^a-z0-9]/g, "_");
    const base = import.meta.env.BASE_URL;
    //console.log("Fetching:", `/opening-moves/${filename}.json`);
    try{
      const res = await fetch(`${base}opening-moves/${filename}.json`);
      if (!res.ok) throw new Error("Not found");
      const moves: string[] = await res.json();
      openingMovesCache.current[opening] = moves;
      return moves.slice(0, limit);
    }catch{
      console.warn(`No moves found for ${opening}`);
      return [];
    }
  }*/

  async function startOpening(opening: string) {
    setScreen("classic");
    setGameOpening(opening);
    const allLines = getOpeningLines(opening);
    const eligiblePracticeLines = allLines.filter(l => practiceLines.includes(l.key));
    function parseMoves(san: string): string[] {
      return san.split(" ")
        .filter(m => !/^[1-9]/.test(m) && m.trim().length > 0)
        .map(m => m)
        .filter(Boolean);
    }
    const newGame = new Chess();
    if (opening !== "None") {
      if(eligiblePracticeLines[0]){
        setShowEffex("Practice: " + eligiblePracticeLines[0]?.label);
        setDisplayAlerts(eligiblePracticeLines[0]?.label);
        stopEffex();
      }
      if(practiceLines.length !== selectedLines.length){
        const starterLines = getOpeningLines(opening);
        for (const selectedLine of selectedLines){
          if(!practiceLines.includes(selectedLine)){
            const filteredLines = starterLines.filter(l => l.key === selectedLine)
            const filterLines = filteredLines[0];
            const selectedLineMoves = filterLines.line;
            console.log("selecting line: " + selectedLine + " with moves: " + selectedLineMoves);
            newGame.reset();
            const selectedMoves = parseMoves(selectedLineMoves);
            const selectedFens = [newGame.fen()];
            for (let i = 0; i < selectedMoves.length; i++) {
              const move = selectedMoves[i];
              if (!move) break;
              newGame.move(move);
              selectedFens.push(newGame.fen());
            }
          }
        }
      }
      for (const practiceLine of eligiblePracticeLines) {
        console.log("Practicing line: " + practiceLine.label + " Moves: " + practiceLine.line);
        newGame.reset();
        let openingMoves = parseMoves(practiceLine.line);
        if(practiceLine.key !== "base_line"){
          let preOpeningMoves = openingMoves.splice(0, baseLineLengths[opening]);
          console.log("pre: " + preOpeningMoves + " " + baseLineLengths[opening]);
          for (let i = 0; i < preOpeningMoves.length; i++) {
            const move = preOpeningMoves[i];
            if (!move) break;
            newGame.move(move);
          }
        }
        let openingFens = [newGame.fen()];
        setBigChessPosition(newGame.fen());
        console.log("post: " + openingMoves);
        await new Promise(resolve => setTimeout(resolve, 1500));
        for (let i = 0; i < openingMoves.length; i++) {
          await new Promise(resolve => setTimeout(resolve, 1500));
          const move = openingMoves[i];
          if (!move) break;
          newGame.move(move);
          setBigChessPosition(newGame.fen());
          openingFens.push(newGame.fen());
        }
        await new Promise(resolve => setTimeout(resolve, 3000));
        setBigChessPosition(openingFens[0]);

        async function playerRunThru(fens: string[]) {
          for (let i = 0; i < fens.length - 1; i++) {
            newGame.load(fens[i]);
            chessGameRef.current = newGame;
            setReqMove(openingMoves[i]);
            while (chessGameRef.current.fen() !== fens[i + 1]) {
              await new Promise(resolve => setTimeout(resolve, 50));
            }
          }
          //setShowEffex("Correct ✅");
          const filename = opening.toLowerCase().replace(/[^a-z0-9]/g, "_");
          const base = import.meta.env.BASE_URL;
          try{
            const res = await fetch(`${base}opening-midarrows/${filename}.json`);
            if (!res.ok) throw new Error("Not found");
            const moves: Record<string, string[]> = await res.json();
            if(moves[practiceLine.key]){
              for(let i = 0; i < moves[practiceLine.key].length; i++){
                const move = moves[practiceLine.key][i];
                const from = move.substring(0, 2);
                const to = move.substring(2, 4);
                if(i === 0){
                  setArrows2(prev => [...prev, {
                    startSquare: from as Square, endSquare: to as Square, color: "#4caf50"
                  }]);
                }else if(i === 1){
                  setArrows2(prev => [...prev, {
                    startSquare: from as Square, endSquare: to as Square, color: "#4c4faf"
                  }]);
                }else{
                  setArrows2(prev => [...prev, {
                    startSquare: from as Square, endSquare: to as Square, color: "#ffaa00"
                  }]);
                }
              }
            }
          }catch{
            console.log("midarrows error");
          }
        }

        /*async function waitAddMoves(minMoves: number) {
          while (daOpeningFensRef.current.length - 1 < minMoves) {
            await new Promise(resolve => setTimeout(resolve, 50));
          }
        }*/

        await playerRunThru(openingFens);

        /*if (openingFens.length - 1 < userProgress.userMinPly) {
          setReqMove("add");
          const infos = await getMoveInfos(openingFens[openingFens.length - 1], opening);
          setMoveInfos(infos);
          await waitAddMoves(userProgress.userMinPly);
          setMoveInfos([]);
        }*/
        await new Promise(resolve => setTimeout(resolve, 8000));
        setReqMove("none");
        if(arrows2.length > 0){
          console.log("arrows2");
          await new Promise(resolve => setTimeout(resolve, 5000));
        }else console.log("nah" + arrows2);
        setArrows2([]);
        setShowEffex("Next: " + (eligiblePracticeLines[eligiblePracticeLines.indexOf(practiceLine) + 1]?.label ?? "End of Practice"));
        setDisplayAlerts(eligiblePracticeLines[eligiblePracticeLines.indexOf(practiceLine) + 1]?.label ?? "");
        stopEffex();
      }
      setPracticeEnded(true);
    }
    if (opening !== "None") {
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
    const startFen = await chooseFirstFen(opening);
    newGame.load(startFen);
    chessGameRef.current = newGame;
    smallGameRef.current = new Chess(startFen);
    tryFenRef.current = new Chess(startFen);
    setChessPosition(newGame.fen());
    setBigChessPosition(newGame.fen());
    setOldFen(newGame.fen());
    highlightKingSquare(newGame, "big");
    setBPosHistory([newGame.fen()]);
    if(selectedLines.includes("Rossolimo_Attack") || selectedLines.includes("rossolimo_attack")){
      setRossolimo(true);
    }
  }

  async function onSquareClick({
    square,
    piece
  }: SquareHandlerArgs){
    const chessGame = chessGameRef.current;
    if (!chessGame) return;
    if (!moveFrom && piece){
      const hasMoveOptions = getMoveOptions(square as Square);
      if (hasMoveOptions){
        setMoveFrom(square);
      }
      return;
    }
    const moves = chessGame.moves({
      square: moveFrom as Square,
      verbose: true
    });
    const foundMove = moves.find(m => m.from === moveFrom && m.to === square);
    if (!foundMove) {
      const hasMoveOptions = getMoveOptions(square as Square);
      setMoveFrom(hasMoveOptions ? square: '');
      return;
    }
    try {
      if (reqMove === "add"){
        chessGame.move({
          from: moveFrom,
          to: square,
          promotion: 'q'
        });
        const ourNewFen = chessGame.fen();
        setShowEffex("Position added to opening pool");
        stopEffex();
        setBigChessPosition(ourNewFen);
        const lines = openingLines[gameOpening] ?? [];
        if (lines.length > 0) {
          //const line = lines.find(l => l.line_key === "base_line")?.moves ?? "";
          //await addMoveToLine(gameOpening, "base_line", line, moveFrom + square);
        }
        const infos = await getMoveInfos(ourNewFen, gameOpening);
        setMoveInfos(infos);
        //console.log("\Added fen: " + chessGame.fen() + " Move: " + moveFrom + square);
      }else if (reqMove !== "none"){
        if(practiceEnded === false){
          const sendthatfen = chessGame.fen();
          chessGame.move({
            from: moveFrom,
            to: square,
            promotion: 'q'
          });
          let playMove = uciToSan(moveFrom + square, sendthatfen);
          if(playMove === reqMove){
            chessGameRef.current = chessGame;
            console.log("Requested move played");
            setBigChessPosition(chessGame.fen());
          }else{
            setShowEffex("Incorrect ❌ (" + reqMove + ")");
            stopEffex();
            console.log("Requested move not played: " + moveFrom + square + " reqMove: " + reqMove + "chesspos: " + bigChessPosition);
            setBigChessPosition(sendthatfen);
            chessGame.undo();
          }
        }else{
          console.log("situation 0");
          const sendthatfen = chessGame.fen();
          setOldFen(chessGame.fen());
          chessGame.move({
            from: moveFrom,
            to: square,
            promotion: 'q'
          });
          setOldMove(moveFrom + square)
          chooseFen(sendthatfen, moveFrom + square);
          setFens(fens.filter(f => f !== sendthatfen));
          //fix-- above is probably wrong
        }
      }else{
        const sendthatfen = chessGame.fen();
        setOldFen(chessGame.fen());
        chessGame.move({
          from: moveFrom,
          to: square,
          promotion: 'q'
        });
        setOldMove(moveFrom + square);
        setisAnalysisMove("real");
        if (screen !== "daily"){
          setChessPosition(chessGame.fen());
          setPosHistory([chessPosition]);
          if(chessGame.isCheckmate() && screen === "classic"){
            console.log("Successful mate in 1 detected");
            triggerEnd("You win! Final result: You mate in 1 " + "Accuracy: " + accuracy/10 + ", Moves played: " + (movesplayed + 1) + ", Highest Streak: " + (highestStreak) + ", Brilliant Moves Played: " + (brilcounter) + ", Best Moves Played: " + (bmcounter) + ", Starting Eval: " + startingEval, accuracy/10, "Win", gameOpening);
            return;
          }
        }else{
          setPosHistory(prev => [...prev, chessGame.fen()]);
          setDailySquares({});
        }
        console.log("PosHistory: " + posHistory);
        if(screen === "daily"){
          setMovesPlayed(prev => {
            const next = prev + 1;
            return next;
          });
          setGameStatus("Moves played: " + (movesplayed + 1)); 
          setBigChessPosition(chessGame.fen()); 
          if (movesplayed < 5){
            dailyNext(sendthatfen, moveFrom + square, fiveFens, fenIndex);
            
          }else{
            findBestMove("analysis", chessGame.fen(), sendthatfen);
          }
        }else{
          chooseFen(sendthatfen, moveFrom + square);
          setFens(fens.filter(f => f !== sendthatfen));
          console.log("removed fen: " + sendthatfen);
        }
      }
    }catch {
      const hasMoveOptions = getMoveOptions(square as Square);
      if (hasMoveOptions){
        setMoveFrom(square);
      }

      return;
    }

    if(reqMove === "none"){
      setSmallSquares(prev => {
        const newSquareStyles = {
          ...prev
        };
        newSquareStyles[moveFrom] = {
          backgroundColor: 'rgba(255,0,0,0.2)'
        };
        newSquareStyles[square] = {
          backgroundColor: 'rgba(255,0,0,0.2)'
        };
        
        return newSquareStyles;
      });
    }

    setMoveFrom('');
    setOptionSquares({});
    setDailySquares({});
  }

  function onPieceDrop({
    sourceSquare,
    targetSquare
  }: PieceDropHandlerArgs) {
    const chessGame = chessGameRef.current;
    if (!chessGame) return false;
    // type narrow targetSquare potentially being null (e.g. if dropped off board)
    if (!targetSquare) {
      return false;
    }

    // try to make the move according to chess.js logic
    try {
      chessGame.move({
        from: sourceSquare,
        to: targetSquare,
        promotion: 'q' // always promote to a queen for example simplicity
      });

      // update the position state upon successful move to trigger a re-render of the chessboard
      setisAnalysisMove("real");
      setChessPosition(chessGame.fen());

      setSmallSquares(prev => {
        const newSquareStyles = {
          ...prev
        };
        newSquareStyles[sourceSquare] = {
          backgroundColor: 'rgba(255,0,0,0.2)'
        };
        newSquareStyles[targetSquare] = {
          backgroundColor: 'rgba(255,0,0,0.2)'
        };

        return newSquareStyles;
      });

      // return true as the move was successful
      return true;
    } catch {
      // return false as the move was not successful
      return false;
    }
  }

  async function HPOnSquareClick({
    square,
    piece
  }: SquareHandlerArgs){
    console.log("TRYING");
    const chessGame = chessGameRef.current;
    if (!chessGame) {console.log("NO CHESSGAME"); 
      return;}
    if (!moveFrom && piece){
      const hasMoveOptions = getMoveOptions(square as Square);
      if (hasMoveOptions){
        setMoveFrom(square);
      }
      console.log("not movefrom?");
      return;
    }
    const moves = chessGame.moves({
      square: moveFrom as Square,
      verbose: true
    });
    const foundMove = moves.find(m => m.from === moveFrom && m.to === square);
    if (!foundMove) {
      const hasMoveOptions = getMoveOptions(square as Square);
      setMoveFrom(hasMoveOptions ? square: '');
      console.log("NOT FOUNDMOVE " + chessGame.fen() + " " + moveFrom + " " + square);
      return;
    }
    try {
      const sendthatfen = chessGame.fen();
      setOldFen(chessGame.fen());
      chessGame.move({
        from: moveFrom,
        to: square,
        promotion: 'q'
      });
      setOldMove(moveFrom + square);
      //setHPPosition(chessGame.fen());
      setPosHistory([chessPosition]);
      //chooseBFen(sendthatfen, moveFrom + square);
      setFens(fens.filter(f => f !== sendthatfen));
      console.log("removed fen: " + sendthatfen);
    }catch {
      const hasMoveOptions = getMoveOptions(square as Square);
      if (hasMoveOptions){
        setMoveFrom(square);
      }
      console.log("BSC FAIL");
      return;
    }

    setMoveFrom('');
    if (screen == "versusHP") {
      setHPSquares({});
    } else {
      setVCSquares({});
    }
    myMoveRef.current = moveFrom + square;
    myMoveSubmittedRef.current = true;
    /*console.log("GETTING EVAL" + chessGame.fen());
    let myEval = 10000;
    try {
      myEval = -1 * await workerD.getEval(chessGame.fen(), 20);
    } catch (e) {
      console.log(e);
    }
    console.log("SUBMITTING EVAL" + myEval);
    myEvalRef.current = myEval;
    myEvalSubmittedRef.current = true;*/
  }

  async function beginOnSquareClick({
    square,
    piece
  }: SquareHandlerArgs){
    console.log("TRYING");
    const chessGame = chessGameRef.current;
    if (!chessGame) {console.log("NO CHESSGAME"); 
      return;}
    if (!moveFrom && piece){
      const hasMoveOptions = getMoveOptions(square as Square);
      if (hasMoveOptions){
        setMoveFrom(square);
      }
      console.log("not movefrom?");
      return;
    }
    //chessGame.load(beginPosition);
    const moves = chessGame.moves({
      square: moveFrom as Square,
      verbose: true
    });
    const foundMove = moves.find(m => m.from === moveFrom && m.to === square);
    if (!foundMove) {
      const hasMoveOptions = getMoveOptions(square as Square);
      setMoveFrom(hasMoveOptions ? square: '');
      console.log("NOT FOUNDMOVE " + chessGame.fen() + " " + moveFrom + " " + square);
      return;
    }
    try {
      const sendthatfen = chessGame.fen();
      setOldFen(chessGame.fen());
      chessGame.move({
        from: moveFrom,
        to: square,
        promotion: 'q'
      });
      setOldMove(moveFrom + square);
      if (screen !== "daily"){
        setBeginPosition(chessGame.fen());
        setPosHistory([chessPosition]);
        if(chessGame.isCheckmate() && screen === "classic"){
          console.log("Successful mate in 1 detected");
          triggerEnd("You win! Final result: You mate in 1 " + "Accuracy: " + accuracy/10 + ", Moves played: " + (movesplayed + 1) + ", Highest Streak: " + (highestStreak) + ", Brilliant Moves Played: " + (brilcounter) + ", Best Moves Played: " + (bmcounter) + ", Starting Eval: " + startingEval, accuracy/10, "Win", gameOpening);
          return;
        }
      }
      chooseBFen(sendthatfen, moveFrom + square);
      setFens(fens.filter(f => f !== sendthatfen));
      console.log("removed fen: " + sendthatfen);
    }catch {
      const hasMoveOptions = getMoveOptions(square as Square);
      if (hasMoveOptions){
        setMoveFrom(square);
      }
      console.log("BSC FAIL");
      return;
    }

    setMoveFrom('');
    setBeginSquares({});
  }

  function smallOnSquareClick({
    square,
    piece
  }: SquareHandlerArgs){
    const smallGame = smallGameRef.current;
    if (!smallGame) return;
    if (!moveFrom && piece){
      const hasMoveOptions = getMoveOptions(square as Square, smallGame);
      if (hasMoveOptions){
        setMoveFrom(square);
      }
      return;
    }
    const moves = smallGame.moves({
      square: moveFrom as Square,
      verbose: true
    });
    const foundMove = moves.find(m => m.from === moveFrom && m.to === square);
    if (!foundMove) {
      console.log(smallGame);
      console.log(moves);
      console.log(moveFrom);
      const hasMoveOptions = getMoveOptions(square as Square, smallGame);
      setMoveFrom(hasMoveOptions ? square: '');
      return;
    }
    try {
      smallGame.move({
        from: moveFrom,
        to: square,
        promotion: 'q'
      });
      setisAnalysisMove("analysis");
      setChessPosition(smallGame.fen());
    }catch (e) {
      console.log(e);
      const hasMoveOptions = getMoveOptions(square as Square, smallGame);
      if (hasMoveOptions){
        setMoveFrom(square);
      }
      return;
    }
    setSmallSquares(prev => {
      const newSquareStyles = {
        ...prev
      };
      newSquareStyles[moveFrom] = {
        backgroundColor: 'rgba(255,0,0,0.2)'
      };
      newSquareStyles[square] = {
        backgroundColor: 'rgba(255,0,0,0.2)'
      };
      return newSquareStyles;
    });
    setMoveFrom('');
    setOptionSquares({});
    setOldMove(moveFrom + square);
  }

  const boardOptions = {
    arrows,
    onSquareClick: smallOnSquareClick,
    position: chessPosition,
    squareStyles: smallSquares,
    id: 'board1',
    darkSquareStyle: isPinkMode? { backgroundColor: '#ff66b3'} : { backgroundColor: '#b58863'},
  };

  const bigBoardOptions = {
    arrows: arrows2,
    arrowOptions: {
      colors: {
        default: "#ffaa00", // yellow
        shift: "#4caf50", // green
        ctrl: "#f44336", // red
        alt: "#9c27b0", // purple
        meta: "#fbbf24", // amber/yellowish
      },
      color: '#ffaa00',
      secondaryColor: '#4caf50',
      tertiaryColor: '#f44336',
      arrowLengthReducerDenominator: 8,
      sameTargetArrowLengthReducerDenominator: 4,
      arrowWidthDenominator: 6,
      activeArrowWidthMultiplier: 0.9,
      opacity: 0.65,
      activeOpacity: 0.5,
      arrowStartOffset: 0,
    },
    onPieceDrop,
    onSquareClick,
    position: bigChessPosition,
    squareStyles: optionSquares,
    id: 'board2',
    darkSquareStyle: isPinkMode? { backgroundColor: '#ff66b3'} : { backgroundColor: '#b58863'},
  };

  const beginBoardOptions = {
    arrows: beginArrows,
    onPieceDrop: onPieceDrop,
    onSquareClick: beginOnSquareClick,
    position: beginPosition,
    squareStyles: beginSquares,
    id: 'board4',
    darkSquareStyle: isPinkMode? { backgroundColor: '#ff66b3'} : { backgroundColor: '#b58863'},
  };

  const HPBoardOptions = {
    arrows: HPArrows,
    /*arrowOptions: {
      opacity: 1.0,
      activeOpacity: 0.5,
    },*/
    onPieceDrop: onPieceDrop,
    onSquareClick: HPOnSquareClick,
    position: HPPosition,
    squareStyles: HPSquares,
    id: 'board4',
    darkSquareStyle: isPinkMode? { backgroundColor: '#ff66b3'} : { backgroundColor: '#b58863'},
  };

  const versusCBoardOptions = {
    arrows: VCArrows,
    onPieceDrop: onPieceDrop,
    onSquareClick: HPOnSquareClick,
    position: VCPosition,
    squareStyles: VCSquares,
    //id: 'board5',
    darkSquareStyle: isPinkMode? { backgroundColor: '#ff66b3'} : { backgroundColor: '#b58863'},
  };

  const versusCBigBoardOptions = {
    arrows: VCArrows,
    onPieceDrop: onPieceDrop,
    onSquareClick: HPOnSquareClick,
    position: VCBigPosition,
    squareStyles: VCSquares,
    //id: 'board2',
    darkSquareStyle: isPinkMode? { backgroundColor: '#ff66b3'} : { backgroundColor: '#b58863'},
  };

  const dailyBoardOptions = {
    arrows,
    onPieceDrop,
    onSquareClick,
    position: bigChessPosition,
    squareStyles: dailySquares,
    id: 'board3',
  };

  if (screen === "title") {
    
    /*let fens = getFensFromPgn("1. c4 e5 2. g3 d6 3. Bg2 c6 4. Nc3 Nf6 5. d4 Qc7 6. Bg5 Nbd7 7. Nf3 Be7 8. O-O h6 9. Bxf6 Nxf6 10. d5 c5 11. e4 Bd7 12. a3 a6 13. Qd3 Rb8 14. Rad1 Qa5 15. Nd2 b5 16. cxb5 axb5 17. f4 exf4 18. gxf4 b4 19. Nc4 Qa7 20. Nb1 bxa3 21. Nbxa3 O-O 22. e5 dxe5 23. fxe5 Ng4 24. Rfe1 Bh4 25. Re2 Ba4 26. Rf1 Rb3 27. Qe4 h5 28. h3 Bd7 29. e6 Qb8 30. hxg4 fxe6 31. Rxf8+ Qxf8 32. gxh5 exd5 33. Qxh4 dxc4 34. Qxc4+ Qf7 35. Bd5");

    let scoreavg = 0;
    let scores: number[] = [];
    getScoresFromFens(fens).then((s) => {
      scores = s;
      scoreavg = scores.reduce((a, b) => a + b, 0) / scores.length;
      console.log(scores);
      console.log(scoreavg);
    });*/

    return (
      <div className="title-screen">
        <div className="auth-bar">
          {user ? (
            <>
              <span>{user.email}</span>
              <button onClick={signOut}>Sign out</button>
            </>
          ) : (
            <div>
              <input
                type="text"
                placeholder="Username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
              <input
                type="email"
                placeholder="Email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <input
                type="password"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button onClick={() => signInWithEmail(email, password)}>Sign in</button>
              <button onClick={() => signUpWithEmail(email, password, username)}>Sign up</button>
            </div>
          )}
        </div>
        <h1>Boggart Chess v0.0.0</h1>
        <div style={{ position: "relative", display: "inline-block" }}>
          <button onClick={() => {
            setShowVersusSelect(prev => !prev);
            //setScreen("versus");
          }}>Versus ▾</button>
          {showVersusSelect && (
            <div style={{
              position: "absolute",
              top: "100%",
              left: 0,
              background: "#000000",
              border: "1px solid #000000",
              borderRadius: 8,
              zIndex: 100,
              minWidth: 200,
              padding: "8px 0"
            }}>
              <div onClick={() => {
                setShowVersusSelect(prev => !prev);
                setScreen("versusHPMenu");
              }}>Versus HP</div>
              <div onClick={() => {
                setShowVersusSelect(prev => !prev);
                setScreen("versusCMenu");
              }}>Versus Classic</div>
            </div>
          )}
        </div>

        <div style={{ position: "relative", display: "inline-block" }}>
          <button onClick={() => {
            setShowOpeningSelect(prev => !prev);
            if(showLineSelect) setShowLineSelect(false);
            if(showStakeSelect) setShowStakeSelect(false);
            userProgress.openings_level_4?.includes(pendingOpening) ? setStake(1) : setStake(0);
            }}>
            Classic Mode ▾
          </button>
          
          {showOpeningSelect && ( 
            <div style={{
              position: "absolute",
              top: "100%",
              left: 0,
              background: "#161b22",
              border: "1px solid #30363d",
              borderRadius: 8,
              zIndex: 100,
              minWidth: 200,
              padding: "8px 0"
            }}>
              {openings
              .filter((opening) => userProgress.openings_level_1?.includes(opening) || userProgress.openings_level_2?.includes(opening) || userProgress.openings_level_3?.includes(opening) || userProgress.openings_level_4?.includes(opening) || levelUnlocks[userProgress.level + 1]?.includes(opening))
              //fix--does that work?
              .map(opening => {
                const isBeaten = userProgress.openings_level_2?.includes(opening);
                const isBeatenTwice = userProgress.openings_level_3?.includes(opening);
                const isBeatenThrice = userProgress.openings_level_4?.includes(opening);
                //const isUnlocked = userProgress.openings_level_1.includes(opening);
                return (
                  <div
                    key={opening}
                    onClick={async () => {
                      setShowOpeningSelect(false);
                      if (opening === "Random") {
                        opening = openings[Math.floor(Math.random() * (openings.length - 3)) + 2];
                      }
                      const openingMaxPly = await getOpeningMaxPly(opening);
                      const allUnlocked = getOpeningLines(opening)
                        .filter(l => !(openingMaxPly < l.plyLength && l.key !== "base_line" && l.key !== "main_line"))
                        .map(l => l.key);
                      setSelectedLines(allUnlocked);
                      setPracticeLines([]);
                      
                      setPendingOpening(opening);
                      setShowLineSelect(true); // ← show picker instead of running immediately
                    }}
                  style={{
                    padding: "10px 16px",
                    //cursor: isUnlocked ? "pointer" : "not-allowed",
                    cursor: "pointer",
                    color: isBeaten ? "rgb(50, 0, 200)" : isBeatenTwice ? "rgb(136, 49, 113)" : isBeatenThrice ? "rgb(0, 200, 0)" : "#e6edf3",
                    //color: isUnlocked ? "#e6edf3" : "#8b949e",
                    fontSize: "0.9rem",
                    opacity: levelUnlocks[userProgress.level + 1]?.includes(opening) ? 0.4 : 1,
                  }}
                  onMouseEnter={e => {
                    e.currentTarget.style.background = "#21262d";
                  }}
                  onMouseLeave={e => (e.currentTarget.style.background = "transparent")}
                >
                  {opening} {isBeaten || isBeatenTwice || isBeatenThrice}
                  {//fix- not sure above works
                  }
                </div>
              );
              })}
            </div>
          )}
          {showLineSelect && (
            <div style={{
              position: "absolute",
              top: "100%",
              left: 0,
              background: "#161b22",
              border: "1px solid #30363d",
              borderRadius: 8,
              zIndex: 100,
              minWidth: 280,
              padding: "12px 16px",
            }}>
              <p style={{ fontSize: 14, fontWeight: 500, margin: "0 0 10px", color: "#e6edf3" }}>
                Select lines for {pendingOpening}
              </p>

              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "#8b949e", marginBottom: 4 }}>
                <span>Line</span>
                <div style={{ display: "flex", gap: 24 }}>
                  <span>Game</span>
                  <span>Practice</span>
                </div>
              </div>
              {getOpeningLines(pendingOpening).map(({ key, label, plyLength }) => {
                let openingMaxPly = 4;
                if(userProgress.openings_level_2?.includes(pendingOpening)){
                  openingMaxPly = 7;
                }else if(userProgress.openings_level_3?.includes(pendingOpening)){
                  openingMaxPly = 10;
                }else if(userProgress.openings_level_4?.includes(pendingOpening)){
                  openingMaxPly = 20;
                }
                const isLocked = (openingMaxPly < plyLength && key !== "base_line" && key !== "main_line");
                const isSelected = selectedLines.includes(key);
                const isPractice = practiceLines.includes(key);
                //const isPractice = false;
                if (stake === 0 && userProgress.openings_level_4?.includes(pendingOpening)) setStake(1);
                return (
                  <div key={key} style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "6px 0",
                    opacity: isLocked ? 0.4 : 1,
                    fontSize: 13,
                    color: "#e6edf3",
                  }}>
                    {/* Game checkbox */}
                    <input
                      type="checkbox"
                      checked={isSelected}
                      disabled={isLocked}
                      title="Include in game"
                      onChange={() => {
                        setSelectedLines(prev =>
                          isSelected ? prev.filter(k => k !== key) : [...prev, key]
                        );
                      }}
                    />
                    <span style={{ flex: 1 }}>
                      {label}
                      <span style={{ fontSize: 11, color: "#8b949e", marginLeft: 6 }}>{plyLength} plies</span>
                      {//isLocked && <span style={{ marginLeft: 4 }}>🔒</span>}
                      isLocked && <span style={{ marginLeft: 4 }}></span>}
                    </span>
                    {/* Practice checkbox */}
                    <input
                      type="checkbox"
                      checked={isPractice}
                      disabled={isLocked}
                      title="Practice with playerRunThru"
                      onChange={() => {
                        setPracticeLines(prev =>
                          isPractice ? prev.filter(k => k !== key) : [...prev, key]
                        );
                      }}
                    />
                  </div>
                );
              })}

              <button style = {{
                background: userProgress.openings_level_4?.includes(pendingOpening) ? "#ff9500" : "#ff950079",
                cursor: userProgress.openings_level_4?.includes(pendingOpening) ? "pointer" : "not-allowed",
                color: userProgress.openings_level_4?.includes(pendingOpening) ? "#e6edf3" : "#8b949e",   
                //outline: userProgress.openings_level_4?.includes(pendingOpening) ? "#e6edf3" : "#8b949e8d",   
                }} onClick={() => {
                  if (userProgress.openings_level_4?.includes(pendingOpening)) setShowStakeSelect(prev => !prev);
                }}>
                {stake === 0 && userProgress.openings_level_4?.includes(pendingOpening) ? "White" : STAKE_COLORS[stake - 1]} Stake {(userProgress.stakes ?? []).filter(o => o === pendingOpening).length > STAKE_COLORS.indexOf(STAKE_COLORS[stake - 1]) && stake > 0 ? "🏆" : ""}{userProgress.openings_level_4?.includes(pendingOpening) ? "" : "🔒"}
              </button>

              {showStakeSelect && ( 
                <div style={{
                  position: "absolute",
                  top: "100%",
                  left: 0,
                  background: "#ff9500",
                  border: "1px solid #30363d",
                  borderRadius: 8,
                  zIndex: 1000,
                  minWidth: 200,
                  padding: "8px 0"
                }}>
                  {STAKE_COLORS
                  .map(stakeColor => {
                    //const stakeCount = userProgress.openings_level_4?.includes(pendingOpening) ? (userProgress.stakes ?? []).filter(o => o === pendingOpening).length : 0;
                    const stakeCount = (userProgress.stakes ?? []).filter(o => o === pendingOpening).length;
                    const isUnlocked = stakeCount >= STAKE_COLORS.indexOf(stakeColor) && userProgress.openings_level_4?.includes(pendingOpening);
                    const isBeaten = stakeCount > STAKE_COLORS.indexOf(stakeColor);
                    return (
                      <div
                        key={stakeColor}
                        onClick={async () => {
                          if(isUnlocked){
                            setShowStakeSelect(false);
                            setStake(STAKE_COLORS.indexOf(stakeColor) + 1);
                            console.log(STAKE_COLORS.indexOf(stakeColor) + 1);
                          }
                        }}
                      style={{
                        padding: "10px 16px",
                        cursor: isUnlocked ? "pointer" : "not-allowed",
                        color: isUnlocked ? "#e6edf3" : "#8b949e",
                        fontSize: "0.9rem",
                      }}
                      onMouseEnter={e => {
                        if(isUnlocked){
                          e.currentTarget.style.background = "#21262d";
                        }else{
                        }
                      }}
                      onMouseLeave={e => (e.currentTarget.style.background = "transparent")}
                    >
                      {stakeColor} {isUnlocked ? "" : "🔒"} {isBeaten ?  "🏆" : ""}
                    </div>
                  );
                  })}
                </div>
              )}

              <button
                style={{ marginTop: 10, width: "100%" }}
                onClick={async () => {
                  setShowLineSelect(false);
                  await startOpening(pendingOpening);
                }}
              >
                Start
              </button>
            </div>
          )}
          
        </div>
        <button onClick={async () => {
          setScreen("daily");
          //if player has played daily game that day, show daily stats instead of starting game
          if (dailyGameHistory.length > 0 && new Date(dailyGameHistory[0].created_at).toDateString() === new Date().toDateString()){
            return;
          }
          setMovesPlayed(0);
          setGameStatus("Moves played: 0");
          setShowPosList(true);
          let fens = await chooseFiveFens();
          setFiveFens(fens);
          setFenIndex(0);
          console.log("Chosen Fens: " + fens);
          //for (let i = 0; i < fens.length; i++){
            chessGameRef.current = new Chess(fens[0]);
            setBigChessPosition(fens[0]);
            const chessGame = chessGameRef.current;
            highlightKingSquare(chessGame, "daily");
          //}
        }}>Daily</button>
        <button onClick={() => setScreen("settings")}>Settings</button>
        <button onClick={() => setScreen("analytics")}>Analytics</button>
        <div className="tierz">{userProgress.tier.slice(1, -1)}</div>
        <div className="tierz">{"Lvl " + userProgress.small_level}</div>
        <button className="begin" style={{
          opacity: userProgress?.small_level > 1 ? 0 : 100,
          cursor: userProgress?.small_level > 1 ? "default" : "pointer",
        }}onClick={() => {
          if(!(userProgress?.small_level > 1)) {
            chessGameRef.current = new Chess();
            setScreen("beginner");
            setPhase(1);
            setBeginPosition("1rk5/8/8/8/4K3/8/8/8 w - - 0 1");
            chooseBFen("", "");
          }
        }}>Play Beginner Mode</button>
      </div>
    );
  }

  if (screen === "settings") {
    return (
      <div>
        <button onClick={() => setScreen("title")}>← Back</button>
        <h2>Settings</h2>
        {/* your settings UI */}
      </div>
    );
  }

  if (screen === "analytics") {
    return (
      <div>
        <button onClick={() => setScreen("title")}>← Back</button>
        <h2>Analytics</h2>
        {gameHistory.map((game) => (
          <li key={game.id}>{new Date(game.created_at).toLocaleDateString()} ({game.result}) — {game.accuracy.toFixed(1)}%, {game.opening}</li>
        ))}
      </div>
    );
  }

  if (screen === "beginner") {
    return (
      <div>
        <button onClick={() => setScreen("title")}>← Back</button>
        <div className="game-container">
          <div className="board-layer">
            <div className="beginboard">
              <div id ="board4">
              <Chessboard
                options={beginBoardOptions}
              />
              </div>
            </div>
          </div>

          <div
            className={`overlay ${showEffex ? "overlay-front" : "overlay-back"}`}
          >
            <div className="effex-box">
              <h3>{showEffex}</h3>
            </div>
          </div>

          <div
            className={`aoverlay ${showPopup ? "aoverlay-front" : "aoverlay-back"}`}
          >
            <div className="popup-box">
              <h3>{showPopup}</h3>
            </div>
          </div>

          <div
            className={`boverlay ${(beginText != "") ? "boverlay-front" : "boverlay-back"}`}
          >
            <div className="begin-box">
              <h3>{beginText}</h3>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (screen === "versusHPMenu") {
    return (
      <div>
        <button onClick={() => setScreen("title")}>← Back</button>
        <button onClick={() => findOrCreateRoom("hp")}>Quick Match</button>
        {/* mode 2 UI */}
        <div style={{ padding: "2rem", color: "#e6edf3" }}>
          <h3>VersusHP</h3>

          {!HPGameRoom ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 300 }}>
              <button onClick={() => createRoom("hp")}>Create Room</button>
              <div>
                <input
                  placeholder="Enter invite code"
                  value={joinCode}
                  onChange={e => setJoinCode(e.target.value)}
                  style={{ marginRight: 8 }}
                />
                <button onClick={() => joinRoom(joinCode, "hp")}>Join Room</button>
              </div>
              {multiplayerError && <p style={{ color: "red" }}>{multiplayerError}</p>}
            </div>
          ) : (
            <div>
              <p>Waiting for opponent...</p>
              <p>Invite code: <strong style={{ fontSize: 24 }}>{HPGameRoom.code}</strong></p>
              <button onClick={() => navigator.clipboard.writeText(HPGameRoom.code)}>
                Copy Code
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (screen === "versusHP") {
    return (
      <div>
        <div style={{ padding: "2rem", color: "#e6edf3" }}>
          <h3>VersusHP</h3>
          {
            HPGameRoom?.status === "active" ? (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", padding: "1rem" }}>
                <div className="me">{isHost ? HPGameRoom.host_username : HPGameRoom.guest_username}
                  <div className="healthBar">{isHost ? HPGameRoom.host_health : HPGameRoom.guest_health}/1000</div>
                  <motion.span className="multBar"
                    style={{ display: "inline-block",  background: MULT_COLORS[myMultColor] }}
                    initial={{ rotate: 0 }}
                    animate={HPGameRoom.round_status === "results" && myMult > 1 && resultPhase === 1 && ((HPGameRoom.dmg_taker == "guest" && isHost) || (!isHost && HPGameRoom.dmg_taker == "host")) ? {rotate: [0, -80, 0.01]} : {rotate: 0}}
                    transition={{ 
                      duration: 0.5, 
                      times: [0, 0.5, 1.0] // Dictates the relative timing of each step
                    }}
                    onAnimationComplete={() => {
                      if (HPGameRoom.round_status === "results" && resultPhase === 1 && ((HPGameRoom.dmg_taker === "guest" && isHost) || (!isHost && HPGameRoom.dmg_taker === "host"))) {
                        setMyWin(HPGameRoom.display_dmg_after);
                        console.log("ROTATE DONE ME");
                        setResultPhase(2);
                        const meMult = isHost ? gameRoomRef.current!.host_mult : gameRoomRef.current!.guest_mult
                        const oppoMult = isHost ? gameRoomRef.current!.guest_mult : gameRoomRef.current!.host_mult
                        setMyMult(meMult);
                        setOppMult(oppoMult);
                        if (meMult >= myMultColor + 1) {
                          setMyMultColor(myMultColor + 1);
                        }
                        if (oppoMult >= oppMultColor + 1) {
                          setOppMultColor(oppMultColor + 1);
                        }
                      } else { //fix not quite sure when we get here
                        console.log("FALSE");
                      }}
                    }>{myMult}x
                  </motion.span>
                </div>

                <span className={`my-triangle ${resultPhase === 2 && !((HPGameRoom.dmg_taker === "guest" && !isHost) || (isHost && HPGameRoom.dmg_taker === "host")) ? "overlay-front" : "overlay-back"}`}></span>
                <span className={`opp-triangle ${resultPhase === 2 && !((HPGameRoom.dmg_taker === "host" && !isHost) || (isHost && HPGameRoom.dmg_taker === "guest")) ? "overlay-front" : "overlay-back"}`}></span>    
              
                <span className={`myeval ${HPGameRoom.round_status == "results" ? "overlay-front" : "overlay-back"}`}>{isHost ? HPGameRoom.host_eval > 0 ? +HPGameRoom.host_eval : HPGameRoom.host_eval : HPGameRoom.guest_eval > 0 ? +HPGameRoom.guest_eval : HPGameRoom.guest_eval}</span>                
                <motion.span initial={{x: 0}} animate={HPGameRoom.round_status === "results" ? { x: myWin > oppWin ? 100 : 0 } : { x: 0 } }  
                  transition={HPGameRoom.round_status === "results" ? { duration: 0.3, delay: 3.0, x: {type: "spring"} } : { duration: 0 }}
                  onAnimationComplete={() => {{setResultPhase(1); console.log("resultPhase " + HPGameRoom.dmg_taker); setMyWin(HPGameRoom.display_dmg);}}  }
                  className={`mywin ${HPGameRoom.round_status == "results" ? "overlay-front" : "overlay-back"}`}>
                  {myWin}{resultPhase === 0 ? `%` : ``}
                </motion.span>
                <motion.span initial={{x: 0}} animate={HPGameRoom.round_status === "results" ? {x: myWin < oppWin ? -100 : 0} : {x: 0} }  
                  transition={HPGameRoom.round_status === "results" ? { duration: 0.3, delay: 3.0 } : { duration: 0 }} 
                  onAnimationComplete={() => {{setResultPhase(1); console.log("resultPhase " + HPGameRoom.dmg_taker); setMyWin(HPGameRoom.display_dmg);}}  }
                  style={{opacity: resultPhase === 0 && HPGameRoom.round_status === "results" ? 1 : 0}}
                  className={`oppwin ${HPGameRoom.round_status == "results" ? "overlay-front" : "overlay-back"}`}>
                  {oppWin}{resultPhase === 0 ? `%` : ``} 
                </motion.span>
                <span className={`oppeval ${HPGameRoom.round_status == "results" ? "overlay-front" : "overlay-back"}`}>{isHost ? HPGameRoom.guest_eval > 0 ? +HPGameRoom.guest_eval : HPGameRoom.guest_eval : HPGameRoom.host_eval > 0 ? +HPGameRoom.host_eval : HPGameRoom.host_eval}</span>
              
                <div className="opp">{isHost ? HPGameRoom.guest_username : HPGameRoom.host_username}{(HPGameRoom.round_status === "results") ? " played " + (isHost ? uciToSan(HPGameRoom.guest_move, HPGameRoom.current_fen) : uciToSan(HPGameRoom.host_move, HPGameRoom.current_fen)) : ""}
                  <div className="oppHealthBar">{isHost ? HPGameRoom.guest_health : HPGameRoom.host_health}/1000</div>
                  <motion.span className="oppMBar"
                    animate={HPGameRoom.round_status === "results" && resultPhase === 1 && ((HPGameRoom.dmg_taker == "host" && isHost) || (!isHost && HPGameRoom.dmg_taker == "guest")) ? {rotate: [0, 45, 0]} : {}}
                    transition={HPGameRoom.round_status === "results" && resultPhase === 1 && ((HPGameRoom.dmg_taker == "host" && isHost) || (!isHost && HPGameRoom.dmg_taker == "guest")) ? { 
                      duration: 0.5, 
                      ease: "easeInOut",
                      times: [0, 0.5, 1.0] // Dictates the relative timing of each step
                    } : {}}
                    onAnimationComplete={() => {{setMyWin(HPGameRoom.display_dmg_after); console.log("ROTATE DONE OPP " + HPGameRoom.round_status === "results" && resultPhase === 1 && ((HPGameRoom.dmg_taker == "host" && isHost) || (!isHost && HPGameRoom.dmg_taker == "guest")))}}  }
                    >{oppMult}x
                  </motion.span>
                </div>
              
              </div> 

              <div className="board-layer">    
                <div className="hpboard">
                  <div id ="board4">
                    <Chessboard
                      options={HPBoardOptions}
                    />
                  </div>
                </div>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", padding: "1rem" }}>
                <div>
                  <p>Your time: {myClock}s</p>
                </div>
                <div>
                  <p>Opponent time: {opponentClock}s</p>
                </div>
              </div>
              <div className={`hp-evals-graph ${DisplayEval !== "" ? "show" : "hide"}`} style={{ display: "flex", justifyContent: "space-between", padding: "1rem" }}>{DisplayEval}</div>
            </div>
          ) : HPGameRoom?.status === "finished" ? (
            <div>
              <h3>Game Over!</h3>
              <p>{
                (isHost ? HPGameRoom.host_health : HPGameRoom.guest_health) >
                (isHost ? HPGameRoom.guest_health : HPGameRoom.host_health)
                  ? "You win!" : HPGameRoom.guest_username + " wins"
              }</p>
              <button onClick={() => { setHPGameRoom(null); setScreen("title"); }}>
                Back to Menu
              </button>
            </div>
          ) : (
            <div>Game Error</div>
          )}
        </div>
      </div>
    );
  }

  if (screen === "versusC") {
    return (
      <div>
        <div style={{ padding: "2rem", color: "#e6edf3" }}>
          <h3>VersusClassic</h3>
          {
            ClassicGameRoom?.status === "active" ? (
            <div>
              <div className="game-container">
                <div className="board-layer">
                  <div className="boards">
                    <div id ="board1">
                    <Chessboard
                      options={versusCBoardOptions}
                    />
                    </div>
                    <div id ="board2">
                    <Chessboard
                      options={versusCBigBoardOptions} // fix
                    />
                    </div>
                  </div>
                </div>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", padding: "1rem" }}>
                <div>
                  <p>Your time: {myClock}s</p>
                </div>
                <div>
                  <p>Opponent time: {opponentClock}s</p>
                </div>
              </div>
              <div className={`versusc-evals-graph ${DisplayEval !== "" ? "show" : "hide"}`} style={{ display: "flex", justifyContent: "space-between", padding: "1rem" }}>{DisplayEval}</div>
            </div> // fix versusc evals graph
          ) : ClassicGameRoom?.status === "finished" ? (
            <div>
              <h3>Game Over!</h3>
              <p>{
                ((isHost && ClassicGameRoom.turn === "whost") || (!isHost && ClassicGameRoom.turn === "wguest"))
                  ? "You win!" : ClassicGameRoom.guest_username + " wins"
              }</p>
              <button onClick={() => { setClassicGameRoom(null); setScreen("title"); }}>
                Back to Menu
              </button>
            </div>
          ) : (
            <div>Game Error</div>
          )}
        </div>
      </div>
    );
  }

  if (screen === "versusCMenu") {
    return (
      <div>
        <button onClick={() => setScreen("title")}>← Back</button>
        <button onClick={() => findOrCreateRoom("classic")}>Quick Match</button>
        {/* mode 2 UI */}
        <div style={{ padding: "2rem", color: "#e6edf3" }}>
          <h3>VersusClassic</h3>

          {!ClassicGameRoom ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 300 }}>
              <button onClick={() => createRoom("classic")}>Create Room</button>
              <div>
                <input
                  placeholder="Enter invite code"
                  value={joinCode}
                  onChange={e => setJoinCode(e.target.value)}
                  style={{ marginRight: 8 }}
                />
                <button onClick={() => joinRoom(joinCode, "classic")}>Join Room</button>
              </div>
              {multiplayerError && <p style={{ color: "red" }}>{multiplayerError}</p>}
            </div>
          ) : (
            <div>
              <p>Waiting for opponent...</p>
              <p>Invite code: <strong style={{ fontSize: 24 }}>{ClassicGameRoom.code}</strong></p>
              <button onClick={() => navigator.clipboard.writeText(ClassicGameRoom.code)}>
                Copy Code
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (screen === "daily") {
    return (
      <div>
        <button onClick={async () => {
          setScreen("title");
          }}>← Back</button>
        {/* mode 3 UI */}
        <div className="statusText">{gameStatus}</div>
        <div className="statusText">{streakMsg}</div>
        <div className="game-container">
          <div className="board-layer">
            <div className="dailyboards">
              <div id ="board3">
              <Chessboard
                options={dailyBoardOptions}
              />
              </div>
            </div>
          </div>

          <div
            className={`overlay ${showEffex ? "overlay-front" : "overlay-back"}`}
          >
          <div className="effex-box">
            <h3>{showEffex}</h3>
          </div>
            {/* result UI */}
          </div>
          <div
            className={`overlay ${gameResult ? "overlay-front" : "overlay-back"}`}
          >
          <div className="result-box">
            <h2>{gameResult}</h2>
            <EvalGraph evals={evalHistory} bPosHistory={bPosHistory} bColors={bColors} onJumpToMove={dailyHandleJumpToMove}/>
            {rankInfo && (
              <div className="rank-info">
                <h3>Your Rankings</h3>
                <p>Today:    #{rankInfo.today.rank}</p>
                <p>This week: #{rankInfo.week.rank}</p>
                <p>All-time:  #{rankInfo.allTime.rank}</p>
              </div>
            )}
            <h3>Past Scores</h3>
            <ul>
              {dailyGameHistory
                .filter((_, index) => index < 20)
                .map((game) => (
                  <li key={game.id}>
                    {new Date(game.created_at).toLocaleDateString()} 
                    {game.accuracy != null ? ` — Accuracy: ${game.accuracy.toFixed(1)}%` : ""}
                    {game.daily_score != null ? ` — Score: ${game.daily_score.toFixed(1)}` : ""}
                  </li>
              ))}
            </ul>
          </div>
            {/* result UI */}
          </div>
        </div>
        <button className={`back-button ${showBack2 ? "show" : "hide"}`} onClick={dailyHandleBack}>Back</button>
        <button className={`back2-button ${showBack2 ? "show" : "hide"}`} onClick={() => {setShowBack2(false); setGameResult(storeGameResult);}}>Back to Graph</button>
        <div className={`evals-graph ${showBack2 ? "show" : "hide"}`}>{DisplayEval}</div>
        <div className={`pos-list ${showPosList ? "show" : "hide"}`}>{PosList}</div>
      </div>
    );
  }

  return ( // classic
    <>
      <button onClick={() => setScreen("title")}>← Menu</button>
      <div className="statusText">{gameStatus}</div>
      <div className="statusText">{streakMsg}</div>
      <div className="game-container">
        <div className="board-layer">
          <div className="boards">
            <div id ="board1">
            <Chessboard
              options={boardOptions}
            />
            </div>
            <div id ="board2">
            <Chessboard
              options={bigBoardOptions}
            />
            </div>
          </div>
        </div>

        <div
          className={`overlay ${showEffex ? "overlay-front" : "overlay-back"}`}
        >
        <div className="effex-box">
          <h3>{showEffex}</h3>
        </div>
          {/* result UI */}
        </div>

        <div
          className={`aoverlay ${showPopup ? "aoverlay-front" : "aoverlay-back"}`}
        >
        <div className="popup-box">
          <h3>{showPopup}</h3>
        </div>
          {/* result UI */}
        </div>
        <div
          className={`overlay ${gameResult ? "overlay-front" : "overlay-back"}`}
        >
        <div className="result-box">
          <h2>{gameResult}</h2>
          <EvalGraph evals={evalHistory} bPosHistory={bPosHistory} bColors={bColors} onJumpToMove={handleJumpToMove}/>
          <h3>Past Games</h3>
          <ul>
            {gameHistory
            //only take most recent 20 games
              .filter((_, index) => index < 20)
              .map((game) => (
              <li key={game.id}>
                {new Date(game.created_at).toLocaleDateString()} ({game.result}) — {game.accuracy.toFixed(1)}%, {game.opening}
              </li>
            ))}
          </ul>
        </div>
          {/* result UI */}
        </div>
      {moveInfos.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(100px, 1fr))", gap: 10, padding: "1rem 0", }}>
          {moveInfos.map(m => (
            <div
              key={m.san}
              style={{
                background: "var(--color-background-primary)",
                border: "0.5px solid var(--color-border-tertiary)",
                borderRadius: "var(--border-radius-lg)",
                padding: 12,
                cursor: "pointer",
                fontSize: 13,
              }}
              onClick={async () => {
                chessGameRef.current?.move({ from: m.from, to: m.to, promotion: "q" });
                setBigChessPosition(chessGameRef.current?.fen() ?? "");
                const ourNewFen = chessGameRef.current?.fen() ?? "";
                setShowEffex("Position added to opening pool");
                stopEffex();
                setBigChessPosition(ourNewFen);
                const lines = openingLines[gameOpening] ?? [];
                if (lines.length > 0) {
                  //const line = lines.find(l => l.line_key === "base_line")?.moves ?? "";
                  //await addMoveToLine(gameOpening, "base_line", line, moveFrom + square);
                }
                const infos = await getMoveInfos(ourNewFen, gameOpening);
                setMoveInfos(infos);
              }}
            >
              <div style={{ fontSize: 17, fontWeight: 500, color: "var(--color-text-primary)", marginBottom: 6 }}>
                {m.san}
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", color: "var(--color-text-secondary)" }}>
                <span>Eval</span>
                <span style={{ fontWeight: 500, color: m.eval > 0 ? "#3B6D11" : "#A32D2D" }}>
                  {m.eval > 0 ? "+" : ""}{m.eval.toFixed(2)}
                </span>
              </div>
              <div>
                {m.main && <span style={{ fontSize: 12, fontWeight: 500, color: "var(--color-text-primary)" }}>Main Line</span>}
              </div>
            </div>
          ))}
        </div>
      )}  
      </div>
      <button className="back-button" onClick={handleBack}>Back</button>
      <button className={`back2-button ${showBack2 ? "show" : "hide"}`} onClick={() => {setShowBack2(false); setGameResult(storeGameResult);}}>Back to Graph</button>
      <div className={`evals-graph ${showBack2 ? "show" : "hide"}`}>{DisplayEval}</div>
      <div className={`alerts ${DisplayAlerts ? "show" : "hide"}`}>{DisplayAlerts}</div>
      </>
  ); 
}
export default App;
