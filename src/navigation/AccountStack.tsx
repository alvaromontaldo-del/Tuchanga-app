import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useMemo } from 'react';
import { colors } from '../constants/theme';
import {
  mergeNativeStackScreenOptions,
  useNativeStackScreenOptions,
} from './useNativeStackScreenOptions';
import type { AccountStackParamList } from './mainTypes';
import { AccountGuestScreen } from '../screens/account/AccountGuestScreen';
import { MyAccountScreen } from '../screens/account/MyAccountScreen';
import { MyJobsScreen } from '../screens/jobs/MyJobsScreen';
import { MyWorkOrdersScreen } from '../screens/jobs/MyWorkOrdersScreen';
import { ContractedWorkOrdersScreen } from '../screens/jobs/ContractedWorkOrdersScreen';
import { ClientMaterialPickupsScreen } from '../screens/client/ClientMaterialPickupsScreen';
import { EditRegistrationScreen } from '../screens/account/EditRegistrationScreen';
import { UserProfileScreen } from '../screens/account/UserProfileScreen';
import { WorkerABMScreen } from '../screens/account/WorkerABMScreen';
import { RegisterStoreScreen } from '../screens/store/RegisterStoreScreen';
import { FavoritesScreen } from '../screens/account/FavoritesScreen';
import { ChangePasswordScreen } from '../screens/account/ChangePasswordScreen';
import { FaqScreen } from '../screens/account/FaqScreen';
import { useAuth } from '../context/AuthContext';
import { ChatConversationScreen } from '../screens/chat/ChatConversationScreen';
import { WorkerProfileScreen } from '../screens/home/WorkerProfileScreen';
import { WorkerPostsScreen } from '../screens/home/WorkerPostsScreen';
import { WorkerReviewsScreen } from '../screens/home/WorkerReviewsScreen';
import { DetalleServicioScreen } from '../screens/servicios/DetalleServicioScreen';
import { CreateMaterialRequestScreen } from '../screens/materials/CreateMaterialRequestScreen';
import { SelectMaterialStoresScreen } from '../screens/materials/SelectMaterialStoresScreen';
import { ClientCompareQuotesScreen } from '../screens/client/ClientCompareQuotesScreen';
import { MaterialOrderDetailScreen } from '../screens/client/MaterialOrderDetailScreen';
import { MaterialOrderSummaryScreen } from '../screens/client/MaterialOrderSummaryScreen';

const Stack = createNativeStackNavigator<AccountStackParamList>();

export function AccountStack() {
  const { isAuthed } = useAuth();
  const stackOptions = useNativeStackScreenOptions();
  const profileChildHeader = useMemo(
    () =>
      mergeNativeStackScreenOptions(stackOptions, {
        headerShown: true,
        headerStyle: { backgroundColor: colors.brandLogoMat },
        headerTitleStyle: { fontWeight: '700', fontSize: 17 },
      }),
    [stackOptions],
  );

  /** Stack separado: si mezclamos invitado + cuenta en un solo stack, al loguear puede quedar la ruta invitada activa. */
  if (!isAuthed) {
    return (
      <Stack.Navigator key="account-guest" screenOptions={{ headerShown: false }}>
        <Stack.Screen name="AccountGuest" component={AccountGuestScreen} />
      </Stack.Navigator>
    );
  }

  return (
    <Stack.Navigator
      key="account-authed"
      initialRouteName="MyAccount"
      screenOptions={mergeNativeStackScreenOptions(stackOptions, { headerShown: false })}
    >
      <Stack.Screen name="MyAccount" component={MyAccountScreen} />
      <Stack.Screen
        name="UserProfile"
        component={UserProfileScreen}
        options={{
          ...profileChildHeader,
          title: 'Perfil',
        }}
      />
      <Stack.Screen
        name="EditRegistration"
        component={EditRegistrationScreen}
        options={{
          ...profileChildHeader,
          title: 'Mis datos',
        }}
      />
      <Stack.Screen name="WorkerABM" component={WorkerABMScreen} />
      <Stack.Screen
        name="RegisterStore"
        component={RegisterStoreScreen}
        options={{
          ...profileChildHeader,
          title: 'Registrar comercio',
        }}
      />
      <Stack.Screen
        name="MyJobs"
        component={MyJobsScreen}
        options={{
          ...profileChildHeader,
          title: 'Mis publicaciones',
        }}
      />
      <Stack.Screen
        name="MyWorkOrders"
        component={MyWorkOrdersScreen}
        options={{
          ...profileChildHeader,
          title: 'Mis trabajos',
        }}
      />
      <Stack.Screen
        name="ContractedWorkOrders"
        component={ContractedWorkOrdersScreen}
        options={{
          ...profileChildHeader,
          title: 'Trabajos contratados',
        }}
      />
      <Stack.Screen
        name="ClientMaterialPickups"
        component={ClientMaterialPickupsScreen}
        options={{
          ...profileChildHeader,
          title: 'Solicitudes de materiales',
        }}
      />
      <Stack.Screen
        name="Favorites"
        component={FavoritesScreen}
        options={{
          ...profileChildHeader,
          title: 'Mis favoritos',
        }}
      />
      <Stack.Screen
        name="ChangePassword"
        component={ChangePasswordScreen}
        options={{
          ...profileChildHeader,
          title: 'Cambiar contraseña',
        }}
      />
      <Stack.Screen
        name="Faq"
        component={FaqScreen}
        options={{
          ...profileChildHeader,
          title: 'Preguntas frecuentes',
        }}
      />
      <Stack.Screen
        name="ChatConversation"
        component={ChatConversationScreen}
        options={{ headerShown: false, title: 'Chat' }}
      />
      <Stack.Screen
        name="WorkerProfile"
        component={WorkerProfileScreen}
        options={{ ...profileChildHeader, title: 'Perfil' }}
      />
      <Stack.Screen
        name="WorkerPosts"
        component={WorkerPostsScreen}
        options={{ ...profileChildHeader, title: 'Publicaciones' }}
      />
      <Stack.Screen
        name="WorkerReviews"
        component={WorkerReviewsScreen}
        options={{ ...profileChildHeader, title: 'Reseñas' }}
      />
      <Stack.Screen
        name="DetalleServicio"
        component={DetalleServicioScreen}
        options={{ ...profileChildHeader, title: 'Detalle del servicio' }}
      />
      <Stack.Screen
        name="CreateMaterialRequest"
        component={CreateMaterialRequestScreen}
        options={{ ...profileChildHeader, title: 'Pedido de materiales' }}
      />
      <Stack.Screen
        name="SelectMaterialStores"
        component={SelectMaterialStoresScreen}
        options={{ ...profileChildHeader, title: 'Seleccionar comercios' }}
      />
      <Stack.Screen
        name="ClientCompareQuotes"
        component={ClientCompareQuotesScreen}
        options={{ ...profileChildHeader, title: 'Cotizaciones de materiales' }}
      />
      <Stack.Screen
        name="MaterialOrderDetail"
        component={MaterialOrderDetailScreen}
        options={{ ...profileChildHeader, title: 'Orden / costo de servicio' }}
      />
      <Stack.Screen
        name="MaterialOrderSummary"
        component={MaterialOrderSummaryScreen}
        options={{ ...profileChildHeader, title: 'Resumen de Pedido' }}
      />
    </Stack.Navigator>
  );
}
