#include "HeroCustomizationComponent.h"
#include "Components/MeshComponent.h"
#include "Materials/MaterialInstanceDynamic.h"

void UHeroCustomizationComponent::ApplySuitConfig(const FHeroSuitConfig& Config)
{
    ActiveConfig = Config;
    AActor* Owner = GetOwner();
    if (!Owner) return;

    TArray<UMeshComponent*> Meshes;
    Owner->GetComponents<UMeshComponent>(Meshes);
    for (UMeshComponent* Mesh : Meshes)
    {
        const int32 MatCount = Mesh->GetNumMaterials();
        for (int32 i = 0; i < MatCount; ++i)
        {
            if (UMaterialInstanceDynamic* MID = Mesh->CreateAndSetMaterialInstanceDynamic(i))
            {
                MID->SetVectorParameterValue(TEXT("PrimaryColor"), ActiveConfig.PrimaryArmorColor);
                MID->SetVectorParameterValue(TEXT("SecondaryColor"), ActiveConfig.SecondaryArmorColor);
                MID->SetVectorParameterValue(TEXT("EmissiveTrimColor"), ActiveConfig.EnergyTrimColor);
                MID->SetScalarParameterValue(TEXT("Metallic"), ActiveConfig.MetallicFactor);
                MID->SetScalarParameterValue(TEXT("Roughness"), ActiveConfig.RoughnessFactor);
                MID->SetScalarParameterValue(TEXT("FresnelIntensity"), ActiveConfig.FresnelRimIntensity);
            }
        }
    }
}

void UHeroCustomizationComponent::ApplyArchetypeDefaults(FName ArchetypeId)
{
    FHeroSuitConfig Defaults;
    if (ArchetypeId == TEXT("AURA-VIXEN"))
    {
        Defaults.PrimaryArmorColor = FLinearColor(0.04f, 0.08f, 0.07f, 1.0f);
        Defaults.EnergyTrimColor = FLinearColor(0.06f, 0.72f, 0.51f, 1.0f);
    }
    else if (ArchetypeId == TEXT("TITAN-04"))
    {
        Defaults.PrimaryArmorColor = FLinearColor(0.24f, 0.18f, 0.10f, 1.0f);
        Defaults.EnergyTrimColor = FLinearColor(1.0f, 0.48f, 0.0f, 1.0f);
    }
    else if (ArchetypeId == TEXT("SOLARIS-PRIME"))
    {
        Defaults.PrimaryArmorColor = FLinearColor(0.88f, 0.85f, 0.76f, 1.0f);
        Defaults.EnergyTrimColor = FLinearColor(0.96f, 0.77f, 0.32f, 1.0f);
    }
    ApplySuitConfig(Defaults);
}
