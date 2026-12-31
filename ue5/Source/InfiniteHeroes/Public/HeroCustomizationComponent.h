#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "HeroCustomizationComponent.generated.h"

USTRUCT(BlueprintType)
struct FHeroSuitConfig
{
    GENERATED_BODY()

    UPROPERTY(EditAnywhere, BlueprintReadWrite)
    FLinearColor PrimaryArmorColor = FLinearColor(0.08f, 0.14f, 0.24f, 1.0f);

    UPROPERTY(EditAnywhere, BlueprintReadWrite)
    FLinearColor SecondaryArmorColor = FLinearColor(0.04f, 0.05f, 0.08f, 1.0f);

    UPROPERTY(EditAnywhere, BlueprintReadWrite)
    FLinearColor EnergyTrimColor = FLinearColor(0.0f, 0.90f, 1.0f, 1.0f);

    UPROPERTY(EditAnywhere, BlueprintReadWrite)
    float MetallicFactor = 0.65f;

    UPROPERTY(EditAnywhere, BlueprintReadWrite)
    float RoughnessFactor = 0.35f;

    UPROPERTY(EditAnywhere, BlueprintReadWrite)
    float FresnelRimIntensity = 1.6f;
};

/**
 * Drives M_Hero_Armor_Master Material Instance Dynamic (MID) parameters
 * synchronized with the authoritative backend JSON schema.
 */
UCLASS(ClassGroup=(Custom), meta=(BlueprintSpawnableComponent))
class INFINITEHEROES_API UHeroCustomizationComponent : public UActorComponent
{
    GENERATED_BODY()

public:
    UFUNCTION(BlueprintCallable, Category = "Heroes|Customization")
    void ApplySuitConfig(const FHeroSuitConfig& Config);

    UFUNCTION(BlueprintCallable, Category = "Heroes|Customization")
    void ApplyArchetypeDefaults(FName ArchetypeId);

protected:
    UPROPERTY(EditDefaultsOnly, BlueprintReadOnly)
    FHeroSuitConfig ActiveConfig;
};
