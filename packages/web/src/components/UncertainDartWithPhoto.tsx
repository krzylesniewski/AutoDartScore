import { useThrowPhoto, type LoadThrowPhoto } from '../camera/use-throw-photo';
import { UncertainDartDialog, type UncertainDartDialogProps } from './UncertainDartDialog';

export interface UncertainDartWithPhotoProps extends Omit<UncertainDartDialogProps, 'photo'> {
  matchId: string;
  loadPhoto: LoadThrowPhoto;
}

// Okno niepewnej lotki ze zdjęciem z telefonu. Osobny komponent, bo ekrany otwierają okno dopiero po swoich wczesnych return.
export function UncertainDartWithPhoto({ matchId, loadPhoto, ...dialog }: UncertainDartWithPhotoProps) {
  const photo = useThrowPhoto(matchId, dialog.entry, loadPhoto);
  return <UncertainDartDialog {...dialog} photo={photo} />;
}
