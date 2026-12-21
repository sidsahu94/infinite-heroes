#pragma once

#include "CoreMinimal.h"
#include "Camera/PlayerCameraManager.h"
#include "LobbyCameraManager.generated.h"

UENUM(BlueprintType)
enum class ELobbyCameraView : uint8
{
    PlaySquad3Quarter,
    HeroHeroicLowAngle,
    LoadoutRackFocus
};

/**
 * Coordinates 0.65s smooth cubic spline transitions across L_MainLobby_Hangar camera rigs.
 */
UCLASS()
class INFINITEHEROES_API ALobbyCameraManager : public APlayerCameraManager
{
    GENERATED_BODY()

public:
    UFUNCTION(BlueprintCallable, Category = "Lobby|Camera")
    void BlendToLobbyView(ELobbyCameraView TargetView, AActor* ViewTargetActor);

    static constexpr float LOBBY_BLEND_DURATION_SEC = 0.65f;
};
