#include "LobbyCameraManager.h"
#include "GameFramework/PlayerController.h"

void ALobbyCameraManager::BlendToLobbyView(ELobbyCameraView TargetView, AActor* ViewTargetActor)
{
    if (!ViewTargetActor || !PCOwner) return;

    FViewTargetTransitionParams Params;
    Params.BlendTime = LOBBY_BLEND_DURATION_SEC;
    Params.BlendFunction = VTBlend_Cubic;
    Params.BlendExp = 2.5f;
    PCOwner->SetViewTarget(ViewTargetActor, Params);
}
