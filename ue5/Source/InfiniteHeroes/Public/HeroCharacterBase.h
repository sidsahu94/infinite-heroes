#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "AbilitySystemInterface.h"
#include "HeroCharacterBase.generated.h"

class USkeletalMeshComponent;
class UAbilitySystemComponent;
class UHeroCustomizationComponent;
class UInputMappingContext;
class UInputAction;

/**
 * INFINITE HEROES — Modular Hero Character Architecture (UE5 Blueprint-Ready)
 * Supports separated skeletal mesh slots for Face (52 ARKit blend shapes),
 * Exosuit Torso, Gauntlets, Greaves, and Back/Wingsuit attachment, wired to GAS
 * and Enhanced Input. (Reference C++ architecture; requires external UE5 toolchain.)
 */
UCLASS(Blueprintable)
class INFINITEHEROES_API AHeroCharacterBase : public ACharacter, public IAbilitySystemInterface
{
    GENERATED_BODY()

public:
    AHeroCharacterBase();

    virtual UAbilitySystemComponent* GetAbilitySystemComponent() const override;

    UFUNCTION(BlueprintCallable, Category = "Heroes|Identity")
    void ApplyHeroArchetype(FName HeroArchetypeId);

protected:
    virtual void BeginPlay() override;
    virtual void SetupPlayerInputComponent(class UInputComponent* PlayerInputComponent) override;

    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Heroes|ModularRig")
    TObjectPtr<USkeletalMeshComponent> HeadMesh;

    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Heroes|ModularRig")
    TObjectPtr<USkeletalMeshComponent> TorsoExosuitMesh;

    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Heroes|ModularRig")
    TObjectPtr<USkeletalMeshComponent> GauntletsMesh;

    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Heroes|ModularRig")
    TObjectPtr<USkeletalMeshComponent> GreavesMesh;

    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Heroes|ModularRig")
    TObjectPtr<USkeletalMeshComponent> WingsuitBackMesh;

    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Heroes|GAS")
    TObjectPtr<UAbilitySystemComponent> AbilitySystem;

    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Heroes|Customization")
    TObjectPtr<UHeroCustomizationComponent> CustomizationComponent;

    UPROPERTY(EditDefaultsOnly, BlueprintReadOnly, Category = "Heroes|Input")
    TObjectPtr<UInputMappingContext> DefaultMappingContext;

    UPROPERTY(EditDefaultsOnly, BlueprintReadOnly, Category = "Heroes|Input")
    TObjectPtr<UInputAction> PrimaryAbilityAction;

    UPROPERTY(EditDefaultsOnly, BlueprintReadOnly, Category = "Heroes|Input")
    TObjectPtr<UInputAction> UltimateAbilityAction;
};
