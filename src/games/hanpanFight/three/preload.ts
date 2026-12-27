import { prefetchVrm } from "@/games/shared/three/VrmPerson";
import { loadFightMotion } from "../motion";
import { FIGHTER_LOOKS } from "./costume";

/** 고르기 화면에 있는 동안 그 선수의 모델과 동작을 미리 받는다 (5~14MB). 첫 시합의 대기 시간이 그만큼 준다 */
export function preloadFighter(ch: number) {
  void loadFightMotion();
  prefetchVrm(FIGHTER_LOOKS[ch % FIGHTER_LOOKS.length]);
}
