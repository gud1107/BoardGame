"use client";

import { useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import type * as THREE from "three";
import type { VRMHumanBoneName } from "@pixiv/three-vrm";
import { addCrouch, addWalk, setBone, BODY_DROP, type BodyFace } from "@/games/shared/three/VrmBody";
import type { SkitAction } from "../skitActions";

/**
 * 인생 상황극 — 고른 선택지를 배우가 몸으로 연기한다 (공개 단계 처음 ACT_SECS초).
 * 각 동작 = 관절 목표(pose) + 표정 + 손에 든 소품 + (나가기만) 무대 위 이동.
 *
 * 관절 규칙 (VrmBody 채널, 팔을 내린 자세 기준): 팔 x− = 앞으로 들기, 오른팔 z+ = 몸 안쪽,
 * 아래팔 x− = 팔꿈치 굽히기, spine/head x+ = 숙이기, 허벅지 x− = 앞으로, 무릎 x+ = 굽히기.
 */

export const ACT_SECS = 7;

const smooth = (k: number) => {
  const x = Math.max(0, Math.min(1, k));
  return x * x * (3 - 2 * x);
};

/** 양팔을 좌우 대칭으로 (오른팔 기준 값, 왼팔은 z를 뒤집어서) */
function arms(o: Float32Array, ux: number, uz: number, lx: number, lz = 0, k = 1) {
  setBone(o, "rightUpperArm", ux * k, 0, uz * k);
  setBone(o, "leftUpperArm", ux * k, 0, -uz * k);
  setBone(o, "rightLowerArm", lx * k, 0, lz * k);
  setBone(o, "leftLowerArm", lx * k, 0, -lz * k);
}

/** 공개 단계 시작 후 `since`초 — 이 동작의 관절 목표를 쓴다. ACT_SECS가 지나면 false(무대 반응 포즈로). */
export function actPose(o: Float32Array, t: number, act: SkitAction, since: number): boolean {
  if (since > ACT_SECS) return false;
  // 들어갈 때 0.35초, 끝날 때 0.5초에 걸쳐 섞는다
  const k = smooth(since / 0.35) * (1 - smooth((since - (ACT_SECS - 0.5)) / 0.5));
  const s = (f: number, p = 0) => Math.sin(t * f + p);
  switch (act) {
    case "sweep": {
      // 허리 숙여 빗자루를 좌우로
      const w = s(4.2);
      setBone(o, "spine", 0.3 * k, w * 0.25 * k, 0);
      setBone(o, "rightUpperArm", -0.55 * k, 0, (0.3 + w * 0.3) * k);
      setBone(o, "rightLowerArm", -0.55 * k);
      setBone(o, "leftUpperArm", -0.85 * k, 0, (-0.25 + w * 0.3) * k);
      setBone(o, "leftLowerArm", -0.8 * k);
      setBone(o, "head", 0.25 * k);
      break;
    }
    case "write": {
      // 왼손에 종이, 오른손 붓/펜이 사각사각
      setBone(o, "rightUpperArm", -0.55 * k, 0, 0.4 * k);
      setBone(o, "rightLowerArm", (-1.45 + s(11) * 0.07) * k, 0, s(5.5) * 0.12 * k);
      setBone(o, "leftUpperArm", -0.5 * k, 0, -0.3 * k);
      setBone(o, "leftLowerArm", -1.45 * k, 0, -0.35 * k);
      setBone(o, "head", 0.42 * k, 0.05 * k);
      setBone(o, "spine", 0.08 * k);
      break;
    }
    case "read":
      // 두 손으로 책을 펴 들고 끄덕끄덕
      arms(o, -0.45, 0.28, -1.65, 0.3, k);
      setBone(o, "head", (0.35 + s(1.6) * 0.05) * k, s(0.7) * 0.12 * k);
      break;
    case "give": {
      // 두 손으로 공손히 내민다 (살짝 숙이며)
      const reach = smooth((since - 0.3) / 0.9);
      arms(o, -0.5 - 0.75 * reach, 0.18, -1.1 + 0.75 * reach, 0.15, k);
      setBone(o, "spine", 0.22 * reach * k);
      setBone(o, "head", 0.15 * k);
      break;
    }
    case "point":
      // 저쪽! 팔을 쭉 뻗어 가리킨다
      setBone(o, "rightUpperArm", -1.45 * k, 0, -0.75 * k);
      setBone(o, "rightLowerArm", -0.05 * k);
      setBone(o, "leftUpperArm", -0.15 * k, 0, -0.35 * k);
      setBone(o, "leftLowerArm", -1.2 * k, 0, -0.6 * k);
      setBone(o, "head", -0.05 * k, -0.5 * k);
      setBone(o, "spine", 0, -0.2 * k);
      break;
    case "bow": {
      // 깊이 숙였다가 천천히 든다 (두 번)
      const b = smooth(((since % 3.2) - 0.1) / 0.7) * (1 - smooth(((since % 3.2) - 2.1) / 0.8));
      setBone(o, "spine", 0.75 * b * k);
      setBone(o, "chest", 0.2 * b * k);
      setBone(o, "head", 0.3 * b * k);
      arms(o, -0.2 * b, 0.35 * b, -0.5 * b, 0.2 * b, k);
      break;
    }
    case "leave":
      // 무대 밖으로 걸어 나갔다가 다시 돌아온다 (actShift가 몸을 옮긴다)
      addWalk(o, t * 8.5, walkAmount(since) * k);
      break;
    case "shout": {
      // 주먹 쥐고 앞으로 내지르며 외친다
      const p = Math.max(0, s(5.5));
      setBone(o, "rightUpperArm", (-1.35 - p * 0.3) * k, 0, -0.1 * k);
      setBone(o, "rightLowerArm", (-0.6 + p * 0.4) * k);
      setBone(o, "leftUpperArm", -0.4 * k, 0, -0.15 * k);
      setBone(o, "leftLowerArm", -1.6 * k);
      setBone(o, "spine", -0.12 * k);
      setBone(o, "head", (-0.15 - p * 0.05) * k);
      break;
    }
    case "eat": {
      // 왼손 그릇, 오른손으로 떠먹기
      const bite = Math.max(0, s(4.2));
      setBone(o, "rightUpperArm", (-0.55 - bite * 0.25) * k, 0, 0.5 * k);
      setBone(o, "rightLowerArm", (-1.5 - bite * 0.75) * k);
      setBone(o, "leftUpperArm", -0.5 * k, 0, -0.25 * k);
      setBone(o, "leftLowerArm", -1.45 * k, 0, -0.3 * k);
      setBone(o, "head", (0.15 - bite * 0.12) * k, 0, s(8.4) * 0.03 * k);
      break;
    }
    case "fold":
      // 팔짱 끼고 버틴다 (발끝 까딱)
      arms(o, -0.55, 0.35, -1.7, 0.9, k);
      setBone(o, "head", -0.08 * k, s(0.9) * 0.15 * k);
      setBone(o, "spine", -0.05 * k);
      o[BODY_DROP] += Math.max(0, s(5)) * 0.008 * k;
      break;
    case "refuse":
      // 두 손바닥을 내밀며 고개를 젓는다
      arms(o, -1.25, 0.2, -0.75, 0, k);
      setBone(o, "head", 0, s(9) * 0.4 * k * (since < 3 ? 1 : 0.3));
      setBone(o, "spine", -0.1 * k);
      break;
    case "think":
      setBone(o, "rightUpperArm", -0.75 * k, 0, 0.25 * k);
      setBone(o, "rightLowerArm", -2.1 * k);
      setBone(o, "leftUpperArm", -0.35 * k, 0, -0.5 * k);
      setBone(o, "leftLowerArm", -1.3 * k);
      setBone(o, "head", 0.1 * k, s(0.8) * 0.18 * k, 0.08 * k);
      break;
    case "hug": {
      // 두 팔을 벌렸다가 꼭 끌어안는다
      const close = smooth((since - 0.9) / 0.6);
      arms(o, -1.35, -0.7 + close * 1.0, -0.3 - close * 0.9, 0, k);
      setBone(o, "spine", 0.12 * close * k, 0, s(2.2) * 0.06 * close * k);
      setBone(o, "head", 0.12 * close * k, 0, 0.12 * close * k);
      break;
    }
    case "money": {
      // 지폐를 세며 침 바르기 — 오른손 엄지가 촥촥
      const flick = s(13);
      setBone(o, "rightUpperArm", -0.55 * k, 0, 0.35 * k);
      setBone(o, "rightLowerArm", (-1.5 + flick * 0.12) * k, 0, flick * 0.08 * k);
      setBone(o, "leftUpperArm", -0.5 * k, 0, -0.3 * k);
      setBone(o, "leftLowerArm", -1.5 * k, 0, -0.35 * k);
      setBone(o, "head", 0.32 * k);
      break;
    }
    case "burn":
      // 횃불을 높이 들었다가 내리꽂는다
      setBone(o, "rightUpperArm", (since < 2.5 ? -2.5 : -1.2) * k, 0, -0.2 * k);
      setBone(o, "rightLowerArm", (since < 2.5 ? -0.3 : -0.2) * k);
      setBone(o, "leftUpperArm", -0.3 * k, 0, -0.4 * k);
      setBone(o, "spine", (since < 2.5 ? -0.1 : 0.3) * k);
      setBone(o, "head", (since < 2.5 ? -0.2 : 0.3) * k);
      break;
    case "work":
      // 왼팔에 노트북을 얹고 오른손으로 타닥타닥
      setBone(o, "leftUpperArm", -0.45 * k, 0, -0.2 * k);
      setBone(o, "leftLowerArm", -1.5 * k, 0, -0.6 * k);
      setBone(o, "rightUpperArm", -0.5 * k, 0, 0.35 * k);
      setBone(o, "rightLowerArm", (-1.4 + s(16) * 0.06) * k, 0, s(3) * 0.1 * k);
      setBone(o, "head", 0.4 * k);
      break;
    case "dance": {
      // 박자 맞춰 엇갈리는 팔 + 무릎 바운스
      const b = s(7.5);
      const bounce = Math.abs(s(7.5));
      setBone(o, "rightUpperArm", (-1.1 + b * 0.6) * k, 0, -0.4 * k);
      setBone(o, "leftUpperArm", (-1.1 - b * 0.6) * k, 0, 0.4 * k);
      setBone(o, "rightLowerArm", -1.2 * k);
      setBone(o, "leftLowerArm", -1.2 * k);
      setBone(o, "spine", 0, b * 0.25 * k, b * 0.08 * k);
      setBone(o, "head", 0, b * 0.2 * k, -b * 0.1 * k);
      setBone(o, "rightUpperLeg", -0.25 * bounce * k);
      setBone(o, "leftUpperLeg", -0.25 * bounce * k);
      setBone(o, "rightLowerLeg", 0.45 * bounce * k);
      setBone(o, "leftLowerLeg", 0.45 * bounce * k);
      o[BODY_DROP] += 0.05 * bounce * k;
      break;
    }
    case "call":
      // 휴대폰을 귀에 대고 고개 끄덕
      setBone(o, "rightUpperArm", -0.55 * k, 0, 0.55 * k);
      setBone(o, "rightLowerArm", -2.35 * k, 0, 0.2 * k);
      setBone(o, "leftUpperArm", -0.2 * k, 0, -0.35 * k);
      setBone(o, "leftLowerArm", -0.9 * k, 0, -0.4 * k);
      setBone(o, "head", (0.05 + s(3) * 0.06) * k, 0, -0.12 * k);
      break;
    case "scroll":
      // 휴대폰 화면을 내려다보며 엄지로 스와이프
      setBone(o, "rightUpperArm", -0.45 * k, 0, 0.35 * k);
      setBone(o, "rightLowerArm", (-1.55 + s(6) * 0.05) * k, 0, 0.2 * k);
      setBone(o, "leftUpperArm", -0.2 * k, 0, -0.15 * k);
      setBone(o, "head", 0.5 * k);
      break;
    case "open": {
      // 짜잔! 두 팔 활짝, 한 번 콩
      const hop = since > 0.4 && since < 0.9 ? Math.sin(((since - 0.4) / 0.5) * Math.PI) : 0;
      arms(o, -2.1, -0.75, -0.25, 0, k);
      setBone(o, "spine", -0.12 * k);
      setBone(o, "head", -0.12 * k);
      o[BODY_DROP] -= hop * 0.09 * k;
      break;
    }
    case "cradle":
      // 아기를 안고 살살 흔든다
      arms(o, -0.5, 0.4, -1.55, 0.65, k);
      setBone(o, "spine", 0.05 * k, 0, s(2.2) * 0.08 * k);
      setBone(o, "head", 0.4 * k, 0, s(2.2) * 0.1 * k);
      break;
    case "sit": {
      // 의자에 털썩 (액트 세트가 의자를 놓는다)
      const d = smooth((since - 0.2) / 0.6);
      setBone(o, "rightUpperLeg", -1.45 * d * k);
      setBone(o, "leftUpperLeg", -1.45 * d * k);
      setBone(o, "rightLowerLeg", 1.45 * d * k);
      setBone(o, "leftLowerLeg", 1.45 * d * k);
      arms(o, -0.55, 0.15, -0.5, 0, d * k);
      setBone(o, "head", 0, s(0.8) * 0.1 * k);
      o[BODY_DROP] += 0.42 * d * k;
      break;
    }
    case "fight": {
      // 가드 올리고 원투
      const j = s(6);
      setBone(o, "rightUpperArm", (-1.25 - Math.max(0, j) * 0.3) * k, 0, 0.3 * k);
      setBone(o, "rightLowerArm", (-1.9 + Math.max(0, j) * 1.6) * k);
      setBone(o, "leftUpperArm", (-1.25 - Math.max(0, -j) * 0.3) * k, 0, -0.3 * k);
      setBone(o, "leftLowerArm", (-1.9 + Math.max(0, -j) * 1.6) * k);
      setBone(o, "spine", 0.15 * k, j * 0.2 * k);
      setBone(o, "head", 0.05 * k);
      break;
    }
    case "wave":
      // 이리 와! 크게 손 흔들기
      setBone(o, "rightUpperArm", -2.55 * k, 0, -0.35 * k);
      setBone(o, "rightLowerArm", (-0.35 + s(8) * 0.35) * k, 0, s(8) * 0.3 * k);
      setBone(o, "leftUpperArm", -0.1 * k, 0, -0.2 * k);
      setBone(o, "head", -0.1 * k, -0.2 * k);
      break;
    case "raise": {
      // 저요! 손 번쩍 + 발돋움
      setBone(o, "rightUpperArm", -2.95 * k, 0, -0.05 * k);
      setBone(o, "rightLowerArm", -0.05 * k);
      setBone(o, "head", -0.12 * k);
      o[BODY_DROP] -= Math.max(0, s(6)) * 0.025 * k;
      break;
    }
    case "cheer": {
      const hop = Math.abs(s(6.5));
      arms(o, -2.7, -0.35, -0.3, 0, k);
      setBone(o, "spine", -0.1 * k);
      o[BODY_DROP] -= hop * 0.05 * k;
      break;
    }
    case "present":
      // 뒤 배경을 손바닥으로 가리키며 설명
      setBone(o, "leftUpperArm", -1.2 * k, 0, 0.85 * k);
      setBone(o, "leftLowerArm", -0.25 * k);
      setBone(o, "rightUpperArm", -0.75 * k, 0, 0.2 * k);
      setBone(o, "rightLowerArm", (-1.3 + s(3.5) * 0.25) * k);
      setBone(o, "head", 0, 0.35 * k * (since % 4 < 2 ? 1 : 0.1));
      break;
    case "propose": {
      // 한쪽 무릎 꿇고 두 손으로 내민다
      const d = smooth((since - 0.2) / 0.7);
      setBone(o, "rightUpperLeg", -1.5 * d * k);
      setBone(o, "rightLowerLeg", 1.55 * d * k);
      setBone(o, "leftUpperLeg", 0.15 * d * k);
      setBone(o, "leftLowerLeg", 1.55 * d * k);
      o[BODY_DROP] += 0.38 * d * k;
      arms(o, -1.3, 0.15, -0.5, 0, k);
      setBone(o, "head", -0.15 * k);
      break;
    }
    case "sick":
      // 배를 움켜쥐고 휘청
      arms(o, -0.35, 0.5, -1.5, 0.65, k);
      setBone(o, "spine", 0.45 * k, 0, s(2) * 0.1 * k);
      setBone(o, "head", 0.25 * k, s(3) * 0.15 * k);
      o[BODY_DROP] += 0.04 * k;
      break;
    case "doze": {
      // 꾸벅… 하다가 화들짝
      const c = (since % 2.4) / 2.4;
      const nod = c < 0.85 ? c / 0.85 : 1 - (c - 0.85) / 0.15;
      setBone(o, "head", (0.6 * nod - 0.1) * k, 0, 0.1 * nod * k);
      setBone(o, "spine", 0.15 * nod * k);
      arms(o, -0.05, 0.05, -0.1, 0, k);
      break;
    }
    case "whisper":
      // 손으로 입을 가리고 몸을 기울여 소곤소곤
      setBone(o, "rightUpperArm", -0.9 * k, 0, 0.55 * k);
      setBone(o, "rightLowerArm", -2.2 * k, 0, 0.3 * k);
      setBone(o, "spine", 0.1 * k, 0.2 * k, -0.18 * k);
      setBone(o, "head", 0.05 * k, 0.25 * k, -0.15 * k);
      break;
    case "exercise": {
      // 팔벌려 뛰기
      const j = (s(6) + 1) / 2;
      arms(o, -0.2 - j * 0.1, -0.3 - j * 2.4, -0.1, 0, k);
      setBone(o, "rightUpperLeg", 0, 0, -0.25 * j * k);
      setBone(o, "leftUpperLeg", 0, 0, 0.25 * j * k);
      o[BODY_DROP] -= Math.abs(s(6)) * 0.05 * k;
      break;
    }
    case "bury": {
      // 쪼그려 앉아 흙을 파고 항아리를 묻는다
      addCrouch(o, 0.85 * k);
      const dig = s(5);
      setBone(o, "rightUpperArm", (-1.0 + dig * 0.3) * k, 0, 0.2 * k);
      setBone(o, "leftUpperArm", (-1.0 - dig * 0.3) * k, 0, -0.2 * k);
      setBone(o, "head", 0.45 * k);
      break;
    }
    case "greet": {
      // 악수하며 위아래로 흔든다
      setBone(o, "rightUpperArm", -0.85 * k, 0, 0.1 * k);
      setBone(o, "rightLowerArm", (-0.55 + s(9) * 0.15) * k);
      setBone(o, "spine", 0.18 * k);
      setBone(o, "head", 0.1 * k);
      break;
    }
    case "toast":
      // 잔을 높이 들고 건배!
      setBone(o, "rightUpperArm", -2.2 * k, 0, -0.15 * k);
      setBone(o, "rightLowerArm", (-0.5 + s(4) * 0.1) * k);
      setBone(o, "leftUpperArm", -0.3 * k, 0, -0.3 * k);
      setBone(o, "leftLowerArm", -1.1 * k);
      setBone(o, "spine", -0.1 * k);
      break;
    case "speak": {
      // 손짓하며 또박또박 말한다
      const g = s(3.4);
      setBone(o, "rightUpperArm", -0.7 * k, 0, -0.2 * k);
      setBone(o, "rightLowerArm", (-1.25 + g * 0.3) * k, 0, -0.3 * k);
      setBone(o, "leftUpperArm", -0.5 * k, 0, 0.1 * k);
      setBone(o, "leftLowerArm", (-1.1 - g * 0.2) * k, 0, 0.3 * k);
      setBone(o, "head", (0.04 + g * 0.03) * k, 0, s(1.7) * 0.05 * k);
      break;
    }
  }
  return true;
}

/** 나가기: 0~2.2초 왼쪽 무대 끝으로 걸어 나가고, 4.4초부터 돌아온다 */
function walkAmount(since: number) {
  return since < 2.4 || (since > 4.4 && since < 6.6) ? 1 : 0;
}

/** 동작 중 배우의 무대 위 이동 — dx(오른쪽 +), 몸 방향(라디안, null = 원래대로) */
export function actShift(act: SkitAction, since: number): { dx: number; turn: number | null } {
  if (act !== "leave" || since > ACT_SECS) return { dx: 0, turn: null };
  const out = smooth(since / 2.4);
  const back = smooth((since - 4.4) / 2.2);
  const dx = -1.7 * out * (1 - back);
  // 나갈 때는 왼쪽(−x)을 보고, 밖에서는 관객을 보고, 돌아올 때는 오른쪽을 본다
  const turn = since < 2.4 ? -Math.PI / 2 : since < 4.4 ? 0 : since < 6.6 ? Math.PI / 2 : null;
  return { dx, turn };
}

export function actFace(act: SkitAction, since: number): BodyFace | null {
  if (since > ACT_SECS) return null;
  switch (act) {
    case "shout":
    case "fight":
      return { angry: 0.6, surprised: 0.4 };
    case "eat":
    case "money":
    case "open":
    case "cheer":
    case "toast":
    case "dance":
    case "hug":
    case "wave":
    case "raise":
      return { happy: 0.85 };
    case "sick":
      return { sad: 0.8 };
    case "doze":
      return { shut: (since % 2.4) / 2.4 < 0.85 };
    case "bow":
    case "give":
    case "propose":
      return { happy: 0.35 };
    case "refuse":
    case "fold":
      return { angry: 0.25 };
    case "whisper":
      return { happy: 0.45, surprised: 0.15 };
    case "burn":
      return { angry: 0.4 };
    default:
      return null;
  }
}

/* ───────────── 소품 ───────────── */

/** 손 뼈 좌표에서 손가락이 가리키는 쪽으로 돌려 세우는 틀 — 소품은 +y가 '손에서 위로 솟는' 방향 */
function Grip({ side, children, tilt = 0 }: { side: 1 | -1; children: ReactNode; tilt?: number }) {
  // 손 뼈 원점 = 손목. 손바닥 가운데쯤(손가락 방향 0.07m)으로 옮기고, 주먹 쥔 손의 위쪽(엄지 쪽)을 +y로
  return (
    <group position={[side * 0.07, 0, 0.02]} rotation-z={side * (Math.PI / 2) + tilt}>
      {children}
    </group>
  );
}

const Std = ({ c, r = 0.7, m = 0, e, ei = 0.6 }: { c: string; r?: number; m?: number; e?: string; ei?: number }) => <meshStandardMaterial color={c} roughness={r} metalness={m} emissive={e ?? "#000"} emissiveIntensity={e ? ei : 0} />;

function Broom() {
  return (
    <group position={[0, -0.25, 0]}>
      <mesh>
        <cylinderGeometry args={[0.014, 0.014, 1.15, 8]} />
        <Std c="#9a7a4e" />
      </mesh>
      <mesh position={[0, -0.62, 0]}>
        <coneGeometry args={[0.13, 0.3, 12, 1, true]} />
        <meshStandardMaterial color="#c9a85c" roughness={1} side={2} />
      </mesh>
    </group>
  );
}
function Brush() {
  return (
    <group position={[0, 0.06, 0]}>
      <mesh>
        <cylinderGeometry args={[0.007, 0.007, 0.2, 8]} />
        <Std c="#5a3a22" />
      </mesh>
      <mesh position={[0, -0.12, 0]}>
        <coneGeometry args={[0.012, 0.045, 8]} />
        <Std c="#141414" />
      </mesh>
    </group>
  );
}
function Paper({ joseon }: { joseon: boolean }) {
  return (
    <mesh position={[0, 0.02, 0.04]} rotation-x={-1.2}>
      <boxGeometry args={[0.2, 0.26, 0.004]} />
      <Std c={joseon ? "#efe3c4" : "#ffffff"} r={0.95} />
    </mesh>
  );
}
function Book({ joseon }: { joseon: boolean }) {
  return (
    <group position={[0, 0.02, 0.06]} rotation-x={-1.05}>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.07, 0, 0]} rotation-y={s * -0.18}>
          <boxGeometry args={[0.14, 0.2, 0.012]} />
          <Std c={joseon ? "#e9dcc0" : "#f6f3ea"} r={0.95} />
        </mesh>
      ))}
      <mesh position={[0, 0, -0.008]}>
        <boxGeometry args={[0.29, 0.21, 0.006]} />
        <Std c={joseon ? "#3b4a6b" : "#b0392f"} r={0.8} />
      </mesh>
    </group>
  );
}
function Pouch({ joseon }: { joseon: boolean }) {
  return joseon ? (
    <group>
      <mesh position={[0, 0.02, 0]}>
        <sphereGeometry args={[0.055, 14, 10]} />
        <Std c="#7a4a2a" r={0.9} />
      </mesh>
      {/* 엽전 꾸러미 */}
      {[0, 1, 2].map((i) => (
        <mesh key={i} position={[0.05 + i * 0.012, 0.09, 0]} rotation-x={Math.PI / 2}>
          <torusGeometry args={[0.018, 0.006, 6, 12]} />
          <Std c="#b08a3a" m={0.7} r={0.35} />
        </mesh>
      ))}
    </group>
  ) : (
    <group position={[0, 0.03, 0.02]}>
      {[0, 1, 2, 3].map((i) => (
        <mesh key={i} position={[i * 0.006, i * 0.004, i * 0.003]} rotation-z={-0.25 + i * 0.16}>
          <boxGeometry args={[0.15, 0.07, 0.002]} />
          <Std c={i % 2 ? "#e9c98a" : "#cfe3c0"} r={0.9} />
        </mesh>
      ))}
    </group>
  );
}
function Torch() {
  const flame = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const f = flame.current;
    if (!f) return;
    const t = clock.elapsedTime;
    f.scale.set(1 + Math.sin(t * 23) * 0.12, 1 + Math.sin(t * 17) * 0.2, 1);
  });
  return (
    <group position={[0, 0.12, 0]}>
      <mesh>
        <cylinderGeometry args={[0.02, 0.016, 0.45, 8]} />
        <Std c="#5a3a22" />
      </mesh>
      <mesh ref={flame} position={[0, 0.3, 0]}>
        <coneGeometry args={[0.06, 0.18, 10]} />
        <meshBasicMaterial color="#ffb347" toneMapped={false} transparent opacity={0.92} />
      </mesh>
      <pointLight position={[0, 0.32, 0]} intensity={2.5} distance={2.2} color="#ff9a3c" />
    </group>
  );
}
function Phone({ lit }: { lit: boolean }) {
  return (
    <group position={[0, 0.04, 0.015]}>
      <mesh>
        <boxGeometry args={[0.072, 0.15, 0.009]} />
        <Std c="#16181d" r={0.3} m={0.4} />
      </mesh>
      <mesh position={[0, 0, 0.0051]}>
        <planeGeometry args={[0.064, 0.136]} />
        <meshBasicMaterial color={lit ? "#9cc9ff" : "#22262e"} toneMapped={false} />
      </mesh>
    </group>
  );
}
function Laptop() {
  return (
    <group position={[0.0, 0.05, 0.1]}>
      <mesh>
        <boxGeometry args={[0.32, 0.016, 0.22]} />
        <Std c="#b9bec8" r={0.35} m={0.6} />
      </mesh>
      <group position={[0, 0.008, -0.11]} rotation-x={-1.85}>
        <mesh position={[0, 0, -0.11]}>
          <boxGeometry args={[0.32, 0.01, 0.22]} />
          <Std c="#b9bec8" r={0.35} m={0.6} />
        </mesh>
        <mesh position={[0, 0.0055, -0.11]} rotation-x={-Math.PI / 2}>
          <planeGeometry args={[0.29, 0.19]} />
          <meshBasicMaterial color="#cfe0ff" toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}
function Baby() {
  return (
    <group position={[0, 0.06, 0.1]} rotation-z={Math.PI / 2}>
      <mesh scale={[1, 1.7, 1]}>
        <sphereGeometry args={[0.08, 16, 12]} />
        <Std c="#f7e6ef" r={1} />
      </mesh>
      <mesh position={[0, 0.15, 0.02]}>
        <sphereGeometry args={[0.058, 16, 12]} />
        <Std c="#f3cfb6" r={0.8} />
      </mesh>
    </group>
  );
}
function Cup({ joseon }: { joseon: boolean }) {
  return (
    <mesh position={[0, 0.05, 0]}>
      <cylinderGeometry args={[0.03, 0.022, 0.06, 14]} />
      <meshStandardMaterial color={joseon ? "#e8e2d2" : "#bfe6c8"} roughness={0.15} transparent opacity={joseon ? 1 : 0.7} />
    </mesh>
  );
}
function Bowl({ joseon }: { joseon: boolean }) {
  return (
    <group position={[0, 0.02, 0.05]}>
      <mesh>
        <sphereGeometry args={[0.07, 18, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} />
        <meshStandardMaterial color={joseon ? "#d9d2c0" : "#f4f4f4"} roughness={0.4} side={2} />
      </mesh>
      <mesh position={[0, -0.012, 0]} rotation-x={-Math.PI / 2}>
        <circleGeometry args={[0.062, 18]} />
        <Std c={joseon ? "#b47a3a" : "#e8b04a"} r={0.8} />
      </mesh>
    </group>
  );
}
function Spoon() {
  return (
    <group position={[0, 0.05, 0]}>
      <mesh>
        <cylinderGeometry args={[0.004, 0.004, 0.14, 6]} />
        <Std c="#c9ccd4" r={0.3} m={0.8} />
      </mesh>
      <mesh position={[0, 0.08, 0]} scale={[1, 1.3, 0.4]}>
        <sphereGeometry args={[0.016, 10, 8]} />
        <Std c="#c9ccd4" r={0.3} m={0.8} />
      </mesh>
    </group>
  );
}
function Bundle() {
  // 봇짐 (등 뒤)
  return (
    <mesh position={[0, 0.12, -0.2]} scale={[1, 0.8, 0.75]}>
      <sphereGeometry args={[0.15, 16, 12]} />
      <Std c="#c7b48a" r={1} />
    </mesh>
  );
}
function Mic() {
  return (
    <group position={[0, 0.06, 0]}>
      <mesh>
        <cylinderGeometry args={[0.014, 0.01, 0.15, 10]} />
        <Std c="#1b1d24" r={0.4} m={0.5} />
      </mesh>
      <mesh position={[0, 0.09, 0]}>
        <sphereGeometry args={[0.026, 12, 10]} />
        <Std c="#9aa0ab" r={0.3} m={0.8} />
      </mesh>
    </group>
  );
}

/** 이 동작에서 손(과 등)에 드는 소품 */
export function actProps(act: SkitAction, joseon: boolean, idol: boolean): Partial<Record<VRMHumanBoneName, ReactNode>> {
  const R = (n: ReactNode, tilt = 0) => ({ rightHand: <Grip side={-1} tilt={tilt}>{n}</Grip> });
  const L = (n: ReactNode, tilt = 0) => ({ leftHand: <Grip side={1} tilt={tilt}>{n}</Grip> });
  switch (act) {
    case "sweep":
      return R(<Broom />);
    case "write":
      return { ...R(<Brush />), ...L(<Paper joseon={joseon} />) };
    case "read":
      return L(<Book joseon={joseon} />);
    case "give":
    case "propose":
    case "money":
      return R(<Pouch joseon={joseon} />);
    case "burn":
      return R(<Torch />);
    case "call":
    case "scroll":
      return R(<Phone lit={act === "scroll"} />);
    case "work":
      return L(<Laptop />);
    case "cradle":
      return L(<Baby />);
    case "toast":
      return R(<Cup joseon={joseon} />);
    case "eat":
      return { ...R(<Spoon />), ...L(<Bowl joseon={joseon} />) };
    case "leave":
      return joseon ? { chest: <Bundle /> } : {};
    case "speak":
    case "shout":
    case "dance":
      return idol ? R(<Mic />) : {};
    default:
      return {};
  }
}

/** 동작에 필요한 무대 소품 (배우 발밑 좌표) — 의자, 항아리 */
export function ActSet({ act, joseon }: { act: SkitAction; joseon: boolean }): ReactNode {
  if (act === "sit")
    return (
      <group position={[0, 0, -0.32]}>
        <mesh position={[0, 0.44, 0]} castShadow>
          <boxGeometry args={[0.46, 0.06, 0.44]} />
          <Std c={joseon ? "#7a5232" : "#2f3542"} />
        </mesh>
        <mesh position={[0, 0.78, -0.2]} castShadow>
          <boxGeometry args={[0.46, 0.62, 0.05]} />
          <Std c={joseon ? "#7a5232" : "#2f3542"} />
        </mesh>
        {[
          [-0.2, -0.18],
          [0.2, -0.18],
          [-0.2, 0.18],
          [0.2, 0.18],
        ].map(([x, z], i) => (
          <mesh key={i} position={[x, 0.21, z]}>
            <boxGeometry args={[0.04, 0.42, 0.04]} />
            <Std c="#1d1f26" />
          </mesh>
        ))}
      </group>
    );
  if (act === "bury")
    return (
      <group position={[0, 0, 0.42]}>
        <mesh position={[0, 0.17, 0]} scale={[1, 1.15, 1]} castShadow>
          <sphereGeometry args={[0.16, 18, 12]} />
          <Std c="#5a3a26" r={0.45} />
        </mesh>
        <mesh position={[0, 0.03, 0]} rotation-x={-Math.PI / 2}>
          <circleGeometry args={[0.32, 20]} />
          <Std c="#4a3826" r={1} />
        </mesh>
      </group>
    );
  return null;
}
