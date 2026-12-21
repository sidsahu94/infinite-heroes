#include "HeroCharacterBase.h"
#include "HeroCustomizationComponent.h"
#include "AbilitySystemComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "EnhancedInputComponent.h"
#include "EnhancedInputSubsystems.h"

AHeroCharacterBase::AHeroCharacterBase()
{
    PrimaryActorTick.bCanEverTick = true;

    TorsoExosuitMesh = CreateDefaultSubobject<USkeletalMeshComponent>(TEXT("TorsoExosuitMesh"));
    TorsoExosuitMesh->SetupAttachment(GetMesh());

    HeadMesh = CreateDefaultSubobject<USkeletalMeshComponent>(TEXT("HeadMesh"));
    HeadMesh->SetupAttachment(GetMesh(), TEXT("head"));
    HeadMesh->SetLeaderPoseComponent(GetMesh());

    GauntletsMesh = CreateDefaultSubobject<USkeletalMeshComponent>(TEXT("GauntletsMesh"));
    GauntletsMesh->SetupAttachment(GetMesh());
    GauntletsMesh->SetLeaderPoseComponent(GetMesh());

    GreavesMesh = CreateDefaultSubobject<USkeletalMeshComponent>(TEXT("GreavesMesh"));
    GreavesMesh->SetupAttachment(GetMesh());
    GreavesMesh->SetLeaderPoseComponent(GetMesh());

    WingsuitBackMesh = CreateDefaultSubobject<USkeletalMeshComponent>(TEXT("WingsuitBackMesh"));
    WingsuitBackMesh->SetupAttachment(GetMesh(), TEXT("spine_03"));

    AbilitySystem = CreateDefaultSubobject<UAbilitySystemComponent>(TEXT("AbilitySystem"));
    AbilitySystem->SetIsReplicated(true);
    AbilitySystem->SetReplicationMode(EGameplayEffectReplicationMode::Mixed);

    CustomizationComponent = CreateDefaultSubobject<UHeroCustomizationComponent>(TEXT("CustomizationComponent"));
}

UAbilitySystemComponent* AHeroCharacterBase::GetAbilitySystemComponent() const
{
    return AbilitySystem.Get();
}

void AHeroCharacterBase::BeginPlay()
{
    Super::BeginPlay();
    if (AbilitySystem)
    {
        AbilitySystem->InitAbilityActorInfo(this, this);
    }
}

void AHeroCharacterBase::ApplyHeroArchetype(FName HeroArchetypeId)
{
    if (CustomizationComponent)
    {
        CustomizationComponent->ApplyArchetypeDefaults(HeroArchetypeId);
    }
}

void AHeroCharacterBase::SetupPlayerInputComponent(UInputComponent* PlayerInputComponent)
{
    Super::SetupPlayerInputComponent(PlayerInputComponent);
    if (UEnhancedInputComponent* EIC = Cast<UEnhancedInputComponent>(PlayerInputComponent))
    {
        // Authoritative GAS ability input triggers bind here in UE5 build
    }
}
